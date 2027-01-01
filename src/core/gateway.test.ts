import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { z } from 'zod';
import { gateway, GatewayError } from './gateway.ts';

const operation = {
  name: 'tasks.add',
  permission: 'tasks.write',
  risk: 'write' as const,
  input: z.strictObject({ title: z.string() }),
  output: z.string(),
  run: (input: unknown): unknown => (input as { title: string }).title,
};

function setup(options: Partial<Parameters<typeof gateway>[0]> = {}) {
  const grants = new Map([[operation.permission, true]]);
  const permissions = {
    isGranted: (name: string) => grants.get(name) === true,
    set: (name: string, granted: boolean) => { grants.set(name, granted); },
  };
  const profile = new AbortController();
  const caller = new AbortController();
  const gate = gateway({
    operations: [operation], permissions, profile: { signal: profile.signal }, ...options,
  });
  return { gate, permissions, profile, caller, call: (input: unknown = { title: 'task' }) =>
    gate.call('tasks_add', input, caller.signal) };
}

function rejects(promise: Promise<unknown>, code: GatewayError['code']) {
  return assert.rejects(promise, error =>
    error instanceof GatewayError && error.code === code && error.message === code && !error.cause);
}

function pending(gate: ReturnType<typeof gateway>) {
  const approval = gate.pending();
  assert.ok(approval);
  return approval;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

test('tools expose normalized names, risk and input schemas for granted operations only', () => {
  const { gate } = setup({ operations: [operation, { ...operation, name: 'tasks.hidden', permission: 'hidden' }] });
  assert.deepEqual(gate.tools(), [{
    name: 'tasks_add', risk: 'write', inputSchema: z.toJSONSchema(operation.input, { io: 'input' }),
  }]);
});

test('invalid names and normalized collisions fail at creation', () => {
  for (const name of ['', 'a'.repeat(49), 'tasks/a']) {
    assert.throws(() => setup({ operations: [{ ...operation, name }] }));
  }
  assert.throws(() => setup({ operations: [operation, { ...operation, name: 'tasks_add' }] }));
});

test('AI calls cannot reach window controls or unknown tools', async () => {
  const { gate, caller } = setup();
  for (const name of ['pending', 'decide', 'setPermission', 'toString', 'tasks.add']) {
    await rejects(gate.call(name, {}, caller.signal), 'UNKNOWN_TOOL');
  }
});

test('permission and input checks refuse calls before opening approval', async () => {
  const { gate, call } = setup();
  await rejects(call(123), 'INVALID_INPUT');
  gate.setPermission(operation.permission, false);
  await rejects(call(), 'FORBIDDEN');
  assert.equal(gate.pending(), undefined);
});

for (const risk of ['read', 'draft'] as const) {
  test(`${risk} runs without approval`, async () => {
    const { gate, call } = setup({ operations: [{ ...operation, risk }] });
    assert.equal(await call(), 'task');
    assert.equal(gate.pending(), undefined);
  });
}

test('external waits for a decision and denial does not run it', async () => {
  const { gate, call } = setup({ operations: [{
    ...operation, risk: 'external', run: () => assert.fail('ran denied operation'),
  }] });
  const result = call();
  await setImmediate();
  const approval = pending(gate);
  assert.equal(approval.risk, 'external');
  assert.equal(gate.decide(approval.id, false), true);
  await rejects(result, 'APPROVAL_DENIED');
});

test('write runs with the exact detached, deeply frozen parsed input shown', async () => {
  const input = { items: [{ title: 'task' }] };
  let shown: unknown;
  let runs = 0;
  const { gate, call } = setup({ operations: [{
    ...operation,
    input: z.object({ items: z.unknown() }).transform(value => ({ ...value, label: 'parsed' })),
    run(value, signal) {
      runs++;
      assert.equal(value, shown);
      assert.equal(signal.aborted, false);
      return 'done';
    },
  }] });
  const result = call(input);
  await setImmediate();
  assert.equal(runs, 0);
  const approval = pending(gate);
  assert.equal(approval.operation, 'tasks.add');
  assert.equal(approval.risk, 'write');
  assert.ok(Object.isFrozen(approval));
  const parsed = approval.input as typeof input;
  shown = parsed;
  assert.notEqual(parsed, input);
  assert.notEqual(parsed.items[0], input.items[0]);
  input.items[0].title = 'changed';
  assert.deepEqual(parsed, { items: [{ title: 'task' }], label: 'parsed' });
  for (const value of [parsed, parsed.items, parsed.items[0]]) assert.ok(Object.isFrozen(value));
  assert.equal(gate.decide(approval.id, true), true);
  assert.equal(await result, 'done');
  assert.equal(runs, 1);
});

test('approval IDs are random, single-use and scoped to one gateway profile', async () => {
  const first = setup();
  const second = setup({ profile: { signal: new AbortController().signal } });
  const firstResult = first.call();
  const secondResult = second.call();
  await setImmediate();
  const { id } = pending(first.gate);
  const secondId = pending(second.gate).id;
  assert.match(id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  assert.notEqual(secondId, id);
  assert.equal(second.gate.decide(id, true), false);
  assert.equal(first.gate.decide(id, true), true);
  assert.equal(first.gate.decide(id, true), false);
  assert.equal(second.gate.decide(secondId, true), true);
  await Promise.all([firstResult, secondResult]);
});

test('expiry drops the approval and settles the waiting call without a decision', async () => {
  let changes = 0;
  const { gate, call } = setup({ approvalMs: 30, onChange: () => { changes++; } });
  const result = call();
  await setImmediate();
  const { id } = pending(gate);
  await rejects(result, 'APPROVAL_EXPIRED');
  assert.equal(changes, 2);
  assert.equal(gate.decide(id, true), false);
  assert.equal(gate.pending(), undefined);
});

test('a decision past the deadline is refused even before the timer fires', async t => {
  const now = t.mock.method(performance, 'now', () => 0);
  const { gate, call } = setup();
  const result = call();
  await setImmediate();
  const { id } = pending(gate);
  now.mock.mockImplementation(() => 30_000);
  assert.equal(gate.decide(id, true), false);
  await rejects(result, 'APPROVAL_EXPIRED');
});

test('permission is checked again between approval and execution', async () => {
  const { gate, call, permissions } = setup();
  const result = call();
  await setImmediate();
  assert.equal(gate.decide(pending(gate).id, true), true);
  permissions.set(operation.permission, false);
  await rejects(result, 'FORBIDDEN');
});

for (const [reason, cancel, code] of [
  ['permission withdrawal', ({ gate }) => gate.setPermission(operation.permission, false), 'FORBIDDEN'],
  ['caller abort', ({ caller }) => caller.abort(), 'CANCELLED'],
  ['profile abort', ({ profile }) => profile.abort(), 'CANCELLED'],
  ['close', ({ gate }) => gate.close(), 'CANCELLED'],
] satisfies [string, (fixture: ReturnType<typeof setup>) => void, GatewayError['code']][]) {
  test(`${reason} drops a pending approval`, async () => {
    const fixture = setup();
    const result = fixture.call();
    await setImmediate();
    const { id } = pending(fixture.gate);
    cancel(fixture);
    assert.equal(fixture.gate.pending(), undefined);
    assert.equal(fixture.gate.decide(id, true), false);
    await rejects(result, code);
  });
}

test('output is parsed and invalid output or handler errors return only codes', async () => {
  const read = (changes: Partial<typeof operation>) =>
    setup({ operations: [{ ...operation, ...changes, risk: 'read' }] }).call();
  assert.equal(await read({ output: z.string().toUpperCase() }), 'TASK');
  await rejects(read({ run: () => ({ secret: true }) }), 'INVALID_OUTPUT');
  await rejects(read({ run: () => { throw new Error('private details'); } }), 'FAILED');
});

test('profile abort drops an in-flight result', async () => {
  const run = deferred<string>();
  const started = deferred<void>();
  const { profile, call } = setup({ operations: [{
    ...operation, risk: 'read', run: () => { started.resolve(); return run.promise; },
  }] });
  const result = call();
  await started.promise;
  profile.abort();
  run.resolve('old profile data');
  await rejects(result, 'CANCELLED');
});

test('concurrent async input parsing opens one approval and refuses the other', async () => {
  const release = deferred<void>();
  const { gate, call } = setup({ operations: [{
    ...operation, input: z.strictObject({ title: z.string() }).refine(async () => { await release.promise; return true; }),
  }] });
  const first = call({ title: 'first' });
  const second = rejects(call({ title: 'second' }), 'APPROVAL_BUSY');
  release.resolve();
  await setImmediate();
  const approval = pending(gate);
  assert.deepEqual(approval.input, { title: 'first' });
  await second;
  await rejects(call({ title: 'third' }), 'APPROVAL_BUSY');
  assert.equal(gate.decide(approval.id, true), true);
  assert.equal(await first, 'first');
  assert.equal(gate.pending(), undefined);
});

test('a tool without input is described as an object and accepts {} or null only', async () => {
  const received: unknown[] = [];
  const { gate, caller } = setup({ operations: [{
    ...operation,
    name: 'tasks.info',
    risk: 'read',
    input: z.null(),
    run(input) { received.push(input); return 'ok'; },
  }] });
  assert.deepEqual(gate.tools(), [{
    name: 'tasks_info',
    risk: 'read',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  }]);
  assert.equal(await gate.call('tasks_info', {}, caller.signal), 'ok');
  assert.equal(await gate.call('tasks_info', null, caller.signal), 'ok');
  assert.deepEqual(received, [null, null]);
  await rejects(gate.call('tasks_info', { a: 1 }, caller.signal), 'INVALID_INPUT');
});

test('non-object offered tool schemas fail at creation unless window-only', () => {
  assert.throws(() => setup({ operations: [{ ...operation, input: z.string() }] }));
  assert.doesNotThrow(() => setup({ operations: [{ ...operation, input: z.string(), windowOnly: true }] }));
});
