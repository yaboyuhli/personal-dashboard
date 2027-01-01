import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { ActiveProfile, CallResult, Profile } from '../shared/bridge.ts';
import type { Database } from '../shared/database.ts';
import type { RegisteredOperation } from '../shared/modules.ts';
import { moduleDatabase, openDatabase } from './database.ts';

const uuid = z.uuid();
const nameSchema = z.string().trim().min(1).max(60);
const metadata = z.strictObject({ name: nameSchema });

export type Migrations = { id: string; migrations: readonly string[] };

type Session = ActiveProfile & {
  controller: AbortController;
  connections: Map<string, DatabaseSync>;
  databases: Map<string, Database>;
};

function writeJson(file: string, value: unknown) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', flush: true });
  renameSync(temporary, file);
}

export class Profiles {
  private readonly directory: string;
  private readonly lastFile: string;
  private readonly modules: readonly Migrations[];
  private active: Session | null = null;

  constructor(userData: string, modules: readonly Migrations[]) {
    this.modules = modules;
    this.directory = join(userData, 'profiles');
    this.lastFile = join(userData, 'last-profile.json');
  }

  private profile(entry: string): Profile {
    const folder = join(this.directory, entry);
    try {
      if (!lstatSync(folder).isDirectory() || !lstatSync(join(folder, 'profile.json')).isFile() ||
          !lstatSync(join(folder, 'data.sqlite')).isFile()) return { id: entry, name: null };
      const { name } = metadata.parse(JSON.parse(readFileSync(join(folder, 'profile.json'), 'utf8')));
      const probe = new DatabaseSync(join(folder, 'data.sqlite'), { readOnly: true });
      try {
        probe.prepare('SELECT name FROM sqlite_schema LIMIT 1').get();
      } finally {
        probe.close();
      }
      return { id: entry, name };
    } catch {
      return { id: entry, name: null };
    }
  }

  list() {
    mkdirSync(this.directory, { recursive: true });
    const profiles = readdirSync(this.directory).filter(entry => uuid.safeParse(entry).success)
      .sort().map(entry => this.profile(entry));
    let last = null;
    try {
      const id = JSON.parse(readFileSync(this.lastFile, 'utf8'));
      if (profiles.some(profile => profile.id === id)) last = id as string;
    } catch {
      // The startup preference is optional.
    }
    const active = this.active && { id: this.active.id, token: this.active.token };
    return { profiles, active, last };
  }

  create(token: unknown, name: unknown): CallResult<ActiveProfile> {
    if (token !== (this.active?.token ?? null)) return { ok: false, code: 'PROFILE_CHANGED' };
    const parsed = nameSchema.safeParse(name);
    if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
    const id = randomUUID();
    mkdirSync(this.directory, { recursive: true });
    const folder = join(this.directory, id);
    mkdirSync(folder);
    writeFileSync(join(folder, 'data.sqlite'), '', { flag: 'wx' });
    writeJson(join(folder, 'profile.json'), { name: parsed.data });
    return this.switch(token, id);
  }

  close() {
    const previous = this.active;
    this.active = null;
    if (!previous) return;
    previous.controller.abort();
    for (const connection of previous.connections.values()) connection.close();
  }

  switch(token: unknown, id: unknown): CallResult<ActiveProfile> {
    if (token !== (this.active?.token ?? null)) return { ok: false, code: 'PROFILE_CHANGED' };
    if (!uuid.safeParse(id).success || typeof id !== 'string') return { ok: false, code: 'INVALID_INPUT' };
    const selected = this.list().profiles.find(profile => profile.id === id);
    if (!selected) return { ok: false, code: 'INVALID_INPUT' };
    this.close();
    if (selected.name === null) return { ok: false, code: 'PROFILE_UNAVAILABLE' };

    const file = join(this.directory, id, 'data.sqlite');
    const connections = new Map<string, DatabaseSync>();
    const databases = new Map<string, Database>();
    try {
      const core = openDatabase(file);
      connections.set('core', core);
      const hasMigrations = core.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'core_migrations'").get();
      const counts = new Map(hasMigrations
        ? core.prepare('SELECT id, count FROM core_migrations').all().map(row => [row.id, row.count])
        : []);
      for (const [module, count] of counts) {
        const known = this.modules.find(entry => entry.id === module)?.migrations.length ?? 0;
        if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
          return { ok: false, code: 'PROFILE_UNAVAILABLE' };
        }
        if (count > known) return { ok: false, code: 'NEWER_DATA' };
      }
      core.exec('CREATE TABLE IF NOT EXISTS core_migrations (id TEXT PRIMARY KEY, count INTEGER NOT NULL)');
      for (const module of this.modules) {
        const connection = openDatabase(file);
        connections.set(module.id, connection);
        const database = moduleDatabase(connection, module.id);
        databases.set(module.id, database);
        const missing = module.migrations.slice(Number(counts.get(module.id) ?? 0));
        if (missing.length) {
          database.transaction(() => {
            for (const migration of missing) database.exec(migration);
            // Use the same connection so schema changes and the count commit together.
            connection.prepare('INSERT INTO core_migrations VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET count = excluded.count')
              .run(module.id, module.migrations.length);
          });
        }
      }
      const identity = { id, token: randomUUID() };
      this.active = { ...identity, controller: new AbortController(), connections, databases };
      try {
        writeJson(this.lastFile, id);
      } catch {
        // Losing the startup preference does not prevent opening a profile.
      }
      return { ok: true, value: identity };
    } catch {
      return { ok: false, code: 'PROFILE_UNAVAILABLE' };
    } finally {
      if (!this.active) {
        for (const connection of connections.values()) connection.close();
      }
    }
  }

  async call(operations: Record<string, RegisteredOperation>, token: unknown, name: unknown, input: unknown): Promise<CallResult> {
    const session = this.active;
    const changed = { ok: false, code: 'PROFILE_CHANGED' } as const;
    if (!session || token !== session.token) return changed;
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
      const output = await operation.run(parsed.data, { database, signal: session.controller.signal });
      if (this.active !== session) return changed;
      const result = await operation.output.safeParseAsync(output);
      if (this.active !== session) return changed;
      return result.success ? { ok: true, value: result.data } : { ok: false, code: 'FAILED' };
    } catch {
      return this.active !== session ? changed : { ok: false, code: 'FAILED' };
    }
  }
}
