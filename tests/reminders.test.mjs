import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Profiles } from '../src/core/profiles.ts';
import { register } from '../src/shared/modules.ts';
import reminderContracts from '../src/modules/reminders/contracts.ts';
import reminders, { migrations, notifications, search } from '../src/modules/reminders/core.ts';
import taskContracts from '../src/modules/tasks/contracts.ts';
import tasks, { migrations as taskMigrations, notifications as taskNotifications } from '../src/modules/tasks/core.ts';

test('due read orders and caps open items, isolates profiles, and refreshes after completion', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-due-'));
  const changes = [];
  const operations = Object.fromEntries([
    ...register('reminders', reminderContracts, reminders),
    ...register('tasks', taskContracts, tasks),
  ].map(operation => [operation.name, operation]));
  const profiles = new Profiles(root, [
    { id: 'reminders', migrations },
    { id: 'tasks', migrations: taskMigrations },
    { id: 'broken', migrations: [] },
  ], { operations, permissionLabels: new Map(), operationLabels: new Map(), onDataChange: id => changes.push(id) });
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });

  const created = await profiles.create(null, 'Personal');
  assert.equal(created.ok, true);
  const { token } = created.value;
  const call = (operation, input) => profiles.call(operations, token, operation, input);
  const now = new Date('2030-01-02T00:00:00.000Z');
  const next = '2030-01-02T00:01:00.000Z';
  for (let minute = 99; minute >= 0; minute--) {
    const due_at = new Date(now.getTime() - minute * 60_000).toISOString();
    assert.deepEqual(await call('reminders.add', { title: `Reminder ${minute}`, due_at }), { ok: true, value: null });
  }
  assert.equal((await call('reminders.add', { title: 'Future', due_at: next })).ok, true);
  assert.equal((await call('tasks.add', { title: 'Undated' })).ok, true);
  assert.equal((await call('tasks.add', { title: 'First', due_at: '2030-01-01T00:00:00.000Z' })).ok, true);

  const contributions = [
    { id: 'broken', contribution: { ...notifications, list: () => [{ id: 'bad', title: 'Bad date', due_at: 'yesterday' }] } },
    { id: 'reminders', contribution: notifications },
    { id: 'tasks', contribution: taskNotifications },
  ];
  const result = await profiles.due(contributions, token, now);
  assert.equal(result.ok, true);
  assert.equal(result.value.incomplete, true);
  assert.equal(result.value.count, 101);
  assert.equal(result.value.next, next);
  const [first, ...rest] = result.value.items;
  assert.equal(first.title, 'First');
  assert.equal(first.moduleId, 'tasks');
  assert.deepEqual(rest.map(item => item.title), Array.from({ length: 99 }, (_, index) => `Reminder ${99 - index}`));

  await new Promise(resolve => setImmediate(resolve));
  changes.length = 0;
  const reminder = rest[0];
  assert.equal((await call(reminder.operation, reminder.input)).ok, true);
  const refreshed = await profiles.due(contributions, token, now);
  assert.equal(refreshed.value.count, 100);
  assert.ok(!refreshed.value.items.some(item => item.id === reminder.id));
  assert.equal(refreshed.value.items.at(-1).title, 'Reminder 0');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(changes, ['reminders']);

  const second = await profiles.create(token, 'Work');
  assert.equal(second.ok, true);
  assert.deepEqual(await profiles.due(contributions, token, now), { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.due(contributions, second.value.token, now),
    { ok: true, value: { items: [], count: 0, next: null, incomplete: true } });
});

test('reminders require a date and keep edits searchable until deleted', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-reminders-'));
  const operations = Object.fromEntries(register('reminders', reminderContracts, reminders)
    .map(operation => [operation.name, operation]));
  const profiles = new Profiles(root, [{ id: 'reminders', migrations }]);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const created = await profiles.create(null, 'Personal');
  assert.equal(created.ok, true);
  const { token } = created.value;
  const call = (operation, input) => profiles.call(operations, token, operation, input);
  const due_at = '2030-01-02T16:00:00.000Z';
  assert.deepEqual(await call('reminders.add', { title: 'Call' }), { ok: false, code: 'INVALID_INPUT' });
  assert.equal((await call('reminders.add', { title: 'Call', due_at })).ok, true);
  const { value: [item] } = await call('reminders.list', null);
  const later = '2030-01-02T17:00:00.000Z';
  assert.equal((await call('reminders.edit', { id: item.id, title: 'Call mum', due_at: later })).ok, true);
  assert.deepEqual((await call('reminders.list', null)).value, [{ ...item, title: 'Call mum', due_at: later }]);
  const contributions = [{ id: 'reminders', search }];
  assert.equal((await profiles.search(contributions, token, 'mum')).value.hits[0].id, item.id);
  assert.equal((await call('reminders.remove', { id: item.id })).ok, true);
  assert.deepEqual((await profiles.search(contributions, token, 'mum')).value.hits, []);
});
