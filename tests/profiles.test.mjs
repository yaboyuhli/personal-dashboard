import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { z } from 'zod';
import { moduleDatabase } from '../src/core/database.ts';
import { Profiles } from '../src/core/profiles.ts';

test('module SQL stays inside its namespace', () => {
  const handle = new DatabaseSync(':memory:');
  try {
    handle.exec('CREATE TABLE beta_items (id PRIMARY KEY); CREATE TABLE core_migrations (id, count)');
    const alpha = moduleDatabase(handle, 'alpha');
    alpha.exec(`
      CREATE TABLE alpha_items (id TEXT PRIMARY KEY, title TEXT);
      CREATE INDEX alpha_title ON alpha_items (title);
      ALTER TABLE alpha_items ADD COLUMN done INTEGER DEFAULT 0;
      INSERT INTO alpha_items VALUES ('a', 'Mine', 0);
    `);
    const own = alpha.prepare('SELECT title FROM alpha_items');
    assert.equal(own.get().title, 'Mine');
    for (const table of ['beta_items', 'core_migrations']) {
      for (const statement of [
        `SELECT * FROM ${table}`,
        `INSERT INTO ${table} (id) VALUES (1)`,
        `UPDATE ${table} SET id = 2`,
        `DELETE FROM ${table}`,
        `SELECT * FROM alpha_items JOIN ${table}`,
        `ALTER TABLE ${table} ADD COLUMN title`,
        `DROP TABLE ${table}`,
      ]) assert.throws(() => alpha.exec(statement), /authoriz|prohibit/, statement);
    }
    for (const statement of [
      "ATTACH ':memory:' AS other",
      'PRAGMA user_version',
      'SELECT * FROM sqlite_schema',
      'CREATE TABLE alpha_catalog AS SELECT * FROM sqlite_schema',
      'DELETE FROM sqlite_schema',
      'ALTER TABLE alpha_items RENAME TO beta_stolen',
      'CREATE TEMP TABLE alpha_temp (id)',
      'CREATE VIEW alpha_view AS SELECT * FROM alpha_items',
      'CREATE TRIGGER alpha_trigger AFTER INSERT ON alpha_items BEGIN SELECT 1; END',
      'CREATE VIRTUAL TABLE alpha_search USING fts5(title)',
      "SELECT load_extension('missing')",
    ]) assert.throws(() => alpha.exec(statement), /authoriz|prohibit|may not be modified/, statement);
    assert.throws(() => alpha.exec('CREATE TABLE alpha_link (id REFERENCES beta_items(id))'), /same module/);
    assert.throws(() => alpha.prepare('SELECT * FROM alpha_link'), /no such table/);
    assert.throws(() => moduleDatabase(handle, 'sqlite').exec('SELECT * FROM sqlite_master'), /authoriz|prohibit/);
    assert.throws(() => moduleDatabase(handle, 'json').exec("SELECT * FROM json_each('[1]')"), /authoriz|prohibit/);
    assert.equal(own.get().title, 'Mine');
  } finally {
    handle.close();
  }
});

test('migrations roll back data and count, and older versions refuse newer data', t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = ['CREATE TABLE alpha_items (value TEXT); INSERT INTO alpha_items VALUES (\'old\')'];
  const original = new Profiles(root, [{ id: 'alpha', migrations: base }]);
  const created = original.create(null, 'Personal');
  assert.equal(created.ok, true);
  const { id } = created.value;
  original.close();

  const broken = new Profiles(root, [{
    id: 'alpha',
    migrations: [...base, "UPDATE alpha_items SET value = 'new'", 'invalid SQL'],
  }]);
  assert.deepEqual(broken.switch(null, id), { ok: false, code: 'PROFILE_UNAVAILABLE' });
  assert.equal(broken.list().active, null);
  const saved = new DatabaseSync(join(root, 'profiles', id, 'data.sqlite'), { readOnly: true });
  try {
    assert.equal(saved.prepare('SELECT value FROM alpha_items').get().value, 'old');
    assert.equal(saved.prepare('SELECT count FROM core_migrations WHERE id = ?').get('alpha').count, 1);
  } finally {
    saved.close();
  }
  const older = new Profiles(root, [{ id: 'alpha', migrations: [] }]);
  assert.deepEqual(older.switch(null, id), { ok: false, code: 'NEWER_DATA' });
  assert.equal(older.list().active, null);
});

test('a slow operation cannot return data after switching profiles', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const profiles = new Profiles(root, [{ id: 'alpha', migrations: [] }]);
  t.after(() => {
    profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const first = profiles.create(null, 'Personal');
  assert.equal(first.ok, true);
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const operations = {
    'alpha.slow': {
      moduleId: 'alpha',
      risk: 'read',
      input: z.null(),
      output: z.string(),
      async run(_, { database, signal }) {
        started.resolve({ database, signal });
        await finish.promise;
        return 'private';
      },
    },
  };
  const pending = profiles.call(operations, first.value.token, 'alpha.slow', null);
  const { database, signal } = await started.promise;
  assert.equal(profiles.create(first.value.token, 'Work').ok, true);
  assert.equal(signal.aborted, true);
  assert.throws(() => database.prepare('SELECT 1'), /not open/);
  finish.resolve();
  assert.deepEqual(await pending, { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.call(operations, first.value.token, 'alpha.slow', null),
    { ok: false, code: 'PROFILE_CHANGED' });
});
