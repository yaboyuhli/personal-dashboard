import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Profiles } from '../src/core/profiles.ts';
import contracts from '../src/modules/tasks/contracts.ts';
import tasks, { migrations } from '../src/modules/tasks/core.ts';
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
