import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Profiles } from '../src/core/profiles.ts';
import { register } from '../src/shared/modules.ts';
import taskContracts from '../src/modules/tasks/contracts.ts';
import tasks, { migrations as taskMigrations, calendar as taskCalendar } from '../src/modules/tasks/core.ts';
import reminderContracts from '../src/modules/reminders/contracts.ts';
import reminders, { migrations as reminderMigrations, calendar as reminderCalendar } from '../src/modules/reminders/core.ts';

test('calendar reads the local range across a clock change and caps isolated results despite a failed module', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-calendar-'));
  const profiles = new Profiles(root, [
    { id: 'tasks', migrations: taskMigrations },
    { id: 'reminders', migrations: reminderMigrations },
    { id: 'broken', migrations: [] },
  ]);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });

  // Midnight to midnight on the US spring change is a 23-hour local day.
  const start = new Date('2026-03-08T00:00:00-05:00').toISOString();
  const end = new Date('2026-03-09T00:00:00-04:00').toISOString();
  const range = { start, end };
  const operations = Object.fromEntries([
    ...register('tasks', taskContracts, tasks),
    ...register('reminders', reminderContracts, reminders),
  ].map(operation => [operation.name, operation]));
  const personal = await profiles.create(null, 'Personal');
  assert.equal(personal.ok, true);
  const { token } = personal.value;
  async function call(operation, input) {
    const result = await profiles.call(operations, token, operation, input);
    assert.equal(result.ok, true);
    return result.value;
  }

  await call('tasks.add', { title: 'At the start', due_at: start });
  await call('tasks.add', { title: 'At the end', due_at: end });
  await call('tasks.add', { title: 'Before', due_at: new Date(Date.parse(start) - 1).toISOString() });
  await call('tasks.add', { title: 'Undated' });
  const last = new Date(Date.parse(end) - 1).toISOString();
  await call('reminders.add', { title: 'Last moment', due_at: last });
  const [reminder] = await call('reminders.list', null);
  await call('reminders.complete', { id: reminder.id });
  const task = (await call('tasks.list', null)).find(item => item.title === 'At the start');
  await call('tasks.setDone', { id: task.id, done: true });

  const contributions = [
    { id: 'broken', contribution: () => { throw new Error('Unavailable'); } },
    { id: 'reminders', contribution: reminderCalendar },
    { id: 'tasks', contribution: taskCalendar },
  ];
  assert.deepEqual(await profiles.calendar(contributions, token, { start, end: start }),
    { ok: false, code: 'INVALID_INPUT' });
  const limit = Date.parse(start) + 62 * 86_400_000;
  assert.deepEqual(await profiles.calendar(contributions, token, { start, end: new Date(limit + 1).toISOString() }),
    { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(await profiles.calendar(contributions, token, range), {
    ok: true, value: { incomplete: true, count: 2, items: [
      { moduleId: 'tasks', id: task.id, title: task.title, at: start, done: true },
      { moduleId: 'reminders', id: reminder.id, title: reminder.title, at: last, done: true },
    ] },
  });

  const middle = new Date(Date.parse(start) + 12 * 3_600_000).toISOString();
  for (let index = 0; index < 1000; index++) {
    await call('tasks.add', { title: `Task ${index}`, due_at: middle });
  }
  const capped = await profiles.calendar(contributions, token, range);
  assert.equal(capped.ok, true);
  assert.equal(capped.value.count, 1002);
  assert.equal(capped.value.items.length, 1000);
  assert.equal(capped.value.items[0].at, start);
  assert.ok(capped.value.items.slice(1).every(item => item.at === middle));

  const pending = Promise.withResolvers();
  const reading = profiles.calendar([{ id: 'tasks', contribution: () => pending.promise }], token, range);
  const work = await profiles.create(token, 'Work');
  assert.equal(work.ok, true);
  pending.resolve(capped.value.items.slice(0, 1).map(({ id, title, at, done }) => ({ id, title, at, done })));
  assert.deepEqual(await reading, { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.calendar(contributions, token, range), { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.calendar(contributions, work.value.token, range),
    { ok: true, value: { items: [], count: 0, incomplete: true } });
});
