import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Profiles } from '../src/core/profiles.ts';
import contracts from '../src/modules/tasks/contracts.ts';
import tasks, { migrations, source } from '../src/modules/tasks/core.ts';
import { reuseSourceResult, selectSourceSnapshot, sourceDay, sourceTime } from '../src/shared/sources.ts';
import { register } from '../src/shared/modules.ts';

test('upgrades existing tasks and validates, orders and clears due dates', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-tasks-'));
  let profiles = new Profiles(root, [{ id: 'tasks', migrations: migrations.slice(0, 1) }]);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const operations = Object.fromEntries(register('tasks', contracts, tasks)
    .map(operation => [operation.name, operation]));
  const created = await profiles.create(null, 'Personal');
  assert.equal(created.ok, true);
  let { token } = created.value;
  const call = (name, input) => profiles.call(operations, token, `tasks.${name}`, input);
  const add = async input => assert.deepEqual(await call('add', input), { ok: true, value: null });
  const list = async () => {
    const result = await call('list', null);
    assert.equal(result.ok, true);
    return result.value;
  };

  const legacyAdd = {
    ...operations['tasks.add'],
    run({ title }, { database }) {
      database.prepare('INSERT INTO tasks_items (id, title, done, created_at) VALUES (?, ?, 0, ?)')
        .run('b429f4c1-a281-4dd5-8b84-c3ffe81dc257', title, '2034-01-01T00:00:00.000Z');
      return null;
    },
  };
  assert.equal((await profiles.call({ 'tasks.add': legacyAdd }, token, 'tasks.add', { title: 'Existing task' })).ok, true);
  await profiles.close();
  profiles = new Profiles(root, [{ id: 'tasks', migrations }]);
  const reopened = await profiles.switch(null, created.value.id);
  assert.equal(reopened.ok, true);
  token = reopened.value.token;
  const [existing] = await list();
  assert.equal(existing.title, 'Existing task');
  assert.equal(existing.due_at, null);

  const invalid = { ok: false, code: 'INVALID_INPUT' };
  for (const due_at of ['2035-02-29T12:00:00Z', '2035-03-01T12:00:00', '2035-03-01T12:00:00+01:00']) {
    assert.deepEqual(await call('add', { title: 'Invalid', due_at }), invalid);
    assert.deepEqual(await call('setDue', { id: existing.id, due_at }), invalid);
  }
  await add({ title: 'Later', due_at: '2035-06-15T14:30:00Z' });
  await add({ title: 'Earlier', due_at: '2035-06-15T14:29:00.000Z' });
  await add({ title: 'Completed', due_at: '2035-06-15T14:28:00.000Z' });
  const [completed, earlier] = await list();
  assert.equal((await call('setDone', { id: completed.id, done: true })).ok, true);
  assert.deepEqual((await list()).map(task => task.title), ['Earlier', 'Later', 'Existing task', 'Completed']);

  assert.equal((await call('setDue', { id: earlier.id, due_at: null })).ok, true);
  const cleared = await list();
  assert.equal(cleared[0].due_at, '2035-06-15T14:30:00.000Z');
  assert.equal(cleared.find(task => task.id === earlier.id).due_at, null);
  assert.deepEqual(await call('setDue', { id: 'a3212b41-e83f-49c0-812a-1b21072abd23', due_at: null }),
    { ok: false, code: 'FAILED' });
});

for (const version of [1, 2]) {
  test(`completion migration from task schema ${version} preserves old tasks`, async t => {
    const root = mkdtempSync(join(tmpdir(), 'dashboard-task-completion-'));
    let profiles = new Profiles(root, [{ id: 'tasks', migrations: migrations.slice(0, version) }]);
    t.after(async () => {
      await profiles.close();
      rmSync(root, { recursive: true, force: true });
    });
    const created = await profiles.create(null, 'Personal');
    const operations = Object.fromEntries(register('tasks', contracts, tasks).map(op => [op.name, op]));
    const id = 'b429f4c1-a281-4dd5-8b84-c3ffe81dc257';
    const legacy = { ...operations['tasks.add'], run(_, { database }) {
      database.prepare('INSERT INTO tasks_items (id, title, done, created_at) VALUES (?, ?, 1, ?)')
        .run(id, 'Finished before upgrade', '2026-01-01T00:00:00Z');
      if (version === 2) database.prepare('UPDATE tasks_items SET due_at = ? WHERE id = ?')
        .run('2026-07-01T12:00:00.000Z', id);
      return null;
    } };
    assert.equal((await profiles.call({ 'tasks.add': legacy }, created.value.token, 'tasks.add', { title: 'Old' })).ok, true);
    await profiles.close();
    profiles = new Profiles(root, [{ id: 'tasks', migrations }]);
    const { value: { token } } = await profiles.switch(null, created.value.id);
    const contributors = [{ ...source, id: 'tasks', name: 'Your tasks' }];
    const row = async () => (await profiles.sources(contributors, token, ['tasks'])).value[0].rows[0].values;
    assert.equal((await row()).title, 'Finished before upgrade');
    const listed = await profiles.call(operations, token, 'tasks.list', null);
    assert.equal(listed.value[0].due_at, version === 2 ? '2026-07-01T12:00:00.000Z' : null);
    assert.equal((await row()).done_on, null);
    const done = async value => assert.equal((await profiles.call(operations, token, 'tasks.setDone', { id, done: value })).ok, true);
    await done(false);
    await done(true);
    assert.match((await row()).done_on, /^\d{4}-\d{2}-\d{2}$/);
    await done(false);
    assert.equal((await row()).done_on, null);
  });
}

test('source reads select only named modules and discard results after switching profiles', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-source-profile-'));
  const profiles = new Profiles(root, [{ id: 'tasks', migrations }, { id: 'other', migrations: [] }]);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const first = (await profiles.create(null, 'First')).value;
  const operations = Object.fromEntries(register('tasks', contracts, tasks).map(op => [op.name, op]));
  assert.equal((await profiles.call(operations, first.token, 'tasks.add', { title: 'Private first task' })).ok, true);
  let otherReads = 0;
  const taskSource = { ...source, id: 'tasks', name: 'Your tasks' };
  const other = { ...taskSource, id: 'other', read: () => { otherReads += 1; throw new Error('private error'); } };
  const result = await profiles.sources([taskSource, other], first.token, ['tasks']);
  assert.equal(result.value[0].rows[0].values.title, 'Private first task');
  assert.equal(otherReads, 0);
  assert.equal((await profiles.sources([taskSource, other], first.token, ['other', 'missing'])).ok, false);
  assert.equal(otherReads, 0);
  const partial = await profiles.sources([taskSource, other], first.token, ['other', 'tasks']);
  assert.equal(partial.value[0].rows, null);
  assert.equal(partial.value[1].rows.length, 1);
  const checked = await profiles.sources([
    { ...taskSource, read: () => Array.from({ length: 2001 }, (_, index) => ({ id: String(index), values: result.value[0].rows[0].values })) },
    { ...other, read: () => [{ title: 'Invalid row', unexpected: 'private value' }] },
  ], first.token, ['tasks', 'other']);
  assert.equal(checked.value[0].rows.length, 2000);
  assert.equal(checked.value[1].rows, null);
  const { promise, resolve } = Promise.withResolvers();
  const pending = profiles.sources([{ ...taskSource, read: () => promise }], first.token, ['tasks']);
  const second = (await profiles.create(first.token, 'Second')).value;
  resolve(result.value[0].rows);
  assert.equal((await pending).ok, false);
  assert.equal((await profiles.sources([taskSource], first.token, ['tasks'])).ok, false);
  assert.deepEqual((await profiles.sources([taskSource], second.token, ['tasks'])).value[0].rows, []);
});

test('the capped task feed keeps open and recently finished tasks, with stable keys across reordering', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  for (const migration of migrations) database.exec(migration);
  const insert = database.prepare('INSERT INTO tasks_items (id, title, done, created_at, done_at) VALUES (?, ?, ?, ?, ?)');
  const created = '2026-12-01T12:00:00.000Z';
  for (let i = 0; i < 2000; i++) insert.run(`legacy-${i}`, 'Legacy', 1, created, null);
  insert.run('finished', 'Finished', 1, created, '2027-01-01T12:00:00.000Z');
  insert.run('open', 'Open', 0, created, null);
  const before = source.read(database);
  assert.equal(before.length, 2000);
  assert.deepEqual(before.slice(0, 2).map(row => row.id), ['open', 'finished']);
  database.prepare('UPDATE tasks_items SET title = ?, done = 0, done_at = NULL WHERE id = ?')
    .run('Reopened', 'finished');
  const after = source.read(database);
  assert.equal(after[0].id, before[1].id);
  assert.equal(after[0].values.title, 'Reopened');
  assert.equal(Object.hasOwn(after[0].values, 'id'), false);
});

test('bad timestamps leave only those cells blank and times use the read formatter', () => {
  const utc = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
  const local = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'America/Los_Angeles' });
  assert.equal(sourceDay('broken'), null);
  assert.equal(sourceTime('broken', utc), null);
  const valid = '2027-01-01T12:00:00.000Z';
  assert.equal(sourceTime(valid, utc), '12:00 PM');
  assert.equal(sourceTime(valid, local), '4:00 AM');
});

test('source refresh preserves unrelated widget snapshots and skips widgets without sources', () => {
  const tasks = { id: 'tasks', name: 'Your tasks', fields: [], rows: [] };
  const notes = { id: 'notes', name: 'Your notes', fields: [], rows: [] };
  const before = new Map([['tasks', tasks], ['notes', notes]]);
  const taskWidget = selectSourceSnapshot(['tasks'], before);
  const noteWidget = selectSourceSnapshot(['notes'], before);
  const refreshedTasks = reuseSourceResult(tasks, structuredClone(tasks));
  assert.strictEqual(refreshedTasks, tasks);
  const after = new Map([['tasks', refreshedTasks], ['notes', { ...notes, rows: [{ id: 'new', values: {} }] }]]);
  assert.strictEqual(selectSourceSnapshot(['tasks'], after, taskWidget), taskWidget);
  assert.notStrictEqual(selectSourceSnapshot(['notes'], after, noteWidget), noteWidget);
  assert.equal(selectSourceSnapshot([], after), undefined);
});
