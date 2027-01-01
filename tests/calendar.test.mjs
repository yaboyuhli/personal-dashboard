import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { Profiles } from '../src/core/profiles.ts';
import { register } from '../src/shared/modules.ts';
import taskContracts from '../src/modules/tasks/contracts.ts';
import tasks, { migrations as taskMigrations, calendar as taskCalendar } from '../src/modules/tasks/core.ts';
import reminderContracts from '../src/modules/reminders/contracts.ts';
import reminders, { migrations as reminderMigrations, calendar as reminderCalendar } from '../src/modules/reminders/core.ts';
import { compactTime, onLocalDay } from '../src/shared/dates.ts';
import { calendarChangeCurrent } from '../src/shared/calendar.ts';

test('month chip times use locale hours and compact US day periods', () => {
  const morning = new Date(2026, 2, 8, 9, 30);
  const afternoon = new Date(2026, 2, 8, 16);
  assert.equal(compactTime('en-US')(morning), '9:30a');
  assert.equal(compactTime('en-US')(afternoon), '4p');
  assert.equal(compactTime('en-GB')(morning), '9:30');
  assert.equal(compactTime('en-GB')(afternoon), '16:00');
});

test('undo survives an out-of-range item but expires after a conflicting refresh', () => {
  const item = { moduleId: 'tasks', id: 'one', title: 'Event', at: '2026-03-08T12:00:00.000Z', done: false };
  const start = '2026-03-08T00:00:00.000Z';
  const end = '2026-03-09T00:00:00.000Z';
  const snapshot = items => ({ start, end, results: { items, count: items.length, incomplete: false } });
  assert.equal(calendarChangeCurrent(snapshot([item]), item), true);
  assert.equal(calendarChangeCurrent(snapshot([]), item), false);
  assert.equal(calendarChangeCurrent(snapshot([]), { ...item, at: end }), true);
  assert.equal(calendarChangeCurrent(snapshot([{ ...item, at: start }]), item), false);
  assert.equal(calendarChangeCurrent(snapshot([{ ...item, done: true }]), item), false);
});

test('moving preserves local wall time across the spring clock change', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const target = new Date(2026, 2, 8);
    assert.equal(onLocalDay('2026-03-07T19:30:15.123Z', target), '2026-03-08T18:30:15.123Z');
    assert.equal(onLocalDay('2026-03-07T07:30:00.000Z', target), undefined);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('module calendar actions supply the inputs of their existing operations', async () => {
  const hook = registerHooks({
    load(url, context, next) {
      if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
      if (!url.endsWith('.tsx')) return next(url, context);
      const source = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
      }).outputText;
      return { format: 'module', source, shortCircuit: true };
    },
  });
  try {
    const { calendarActions: tasks } = await import('../src/modules/tasks/ui.tsx');
    const { calendarActions: reminders } = await import('../src/modules/reminders/ui.tsx');
    const id = 'ad308adf-d658-4d87-a31e-02b7e49e36d1';
    const title = 'Calendar item';
    const at = '2026-03-08T18:30:15.123Z';
    const item = { id, title, at, done: false };
    const due = { title, due_at: at };
    assert.deepEqual(tasks.add(title, at), { operation: 'tasks.add', input: due });
    assert.deepEqual(tasks.move(item, at), { operation: 'tasks.setDue', input: { id, due_at: at } });
    assert.deepEqual(tasks.complete(item), { operation: 'tasks.setDone', input: { id, done: true } });
    assert.deepEqual(tasks.reopen(item), { operation: 'tasks.setDone', input: { id, done: false } });
    assert.deepEqual(reminders.add(title, at), { operation: 'reminders.add', input: due });
    assert.deepEqual(reminders.move(item, at), { operation: 'reminders.edit', input: { id, ...due } });
    assert.deepEqual(reminders.complete(item), { operation: 'reminders.complete', input: { id } });
    assert.equal(reminders.reopen, undefined);
  } finally {
    hook.deregister();
  }
});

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
