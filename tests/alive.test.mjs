import assert from 'node:assert/strict';
import test from 'node:test';
import { createNumberAnimator, createTaskTickController } from '../src/window/alive.ts';

test('number animator ends at the exact value after quick repeated changes', () => {
  const anim = createNumberAnimator(10, 400);
  assert.equal(anim.isRunning(), false);

  anim.setTarget(50, 0);
  assert.equal(anim.isRunning(), true);
  const mid1 = anim.step(100);
  assert.equal(mid1.done, false);
  assert.ok(mid1.value > 10 && mid1.value < 50);

  // Quick repeated target changes before finishing
  anim.setTarget(120, 120);
  anim.step(200);
  anim.setTarget(37.5, 220);
  assert.equal(anim.isRunning(), true);

  const end = anim.step(620);
  assert.equal(end.done, true);
  assert.equal(end.value, 37.5);
  assert.equal(anim.isRunning(), false);
});

test('number animator does not run when idle or when motion is off', () => {
  const idle = createNumberAnimator(42, 400);
  assert.equal(idle.isRunning(), false);
  assert.deepEqual(idle.step(1000), { value: 42, done: true });

  const off = createNumberAnimator(10, 0);
  assert.equal(off.setTarget(99, 0), 99);
  assert.equal(off.isRunning(), false);
  assert.deepEqual(off.step(0), { value: 99, done: true });
});

test('quick ticking and unticking clears timers and leaves nothing running when idle', () => {
  let nextId = 1;
  const timers = new Map();
  const ctrl = createTaskTickController({
    sparkMs: 420,
    holdMs: 450,
    fadeMs: 200,
    openOnly: true,
    motionOff: () => false,
    setTimeout(fn) {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  });

  assert.equal(ctrl.activeTimers(), 0);

  // Rapid tick -> untick -> tick -> untick
  ctrl.tick('t1');
  assert.equal(ctrl.isSparking('t1'), true);
  assert.equal(ctrl.isHeld('t1'), true);
  assert.ok(ctrl.activeTimers() > 0);

  ctrl.untick('t1');
  assert.equal(ctrl.isSparking('t1'), false);
  assert.equal(ctrl.isHeld('t1'), false);
  assert.equal(ctrl.activeTimers(), 0);
  assert.equal(timers.size, 0);

  ctrl.tick('t1');
  ctrl.untick('t1');
  assert.equal(ctrl.activeTimers(), 0);
  assert.equal(timers.size, 0);
});

test('task tick controller schedules nothing when motion is off', () => {
  let scheduled = 0;
  const ctrl = createTaskTickController({
    sparkMs: 420,
    holdMs: 450,
    fadeMs: 200,
    openOnly: true,
    motionOff: () => true,
    setTimeout() {
      scheduled++;
      return scheduled;
    },
    clearTimeout() {},
  });

  ctrl.tick('t1');
  assert.equal(scheduled, 0);
  assert.equal(ctrl.isSparking('t1'), false);
  assert.equal(ctrl.isHeld('t1'), false);
  assert.equal(ctrl.activeTimers(), 0);
});

test('per-task request numbering ignores stale failures and clears restoring when open', () => {
  let nextId = 1;
  const timers = new Map();
  const ctrl = createTaskTickController({
    sparkMs: 420,
    holdMs: 450,
    fadeMs: 200,
    openOnly: true,
    motionOff: () => false,
    setTimeout(fn) {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  });

  // tick (1) -> untick (2) -> tick (3)
  const s1 = ctrl.begin('t1');
  ctrl.tick('t1');
  const s2 = ctrl.begin('t1');
  ctrl.untick('t1');
  const s3 = ctrl.begin('t1');
  ctrl.tick('t1');

  // Late failure of s1 and late success of s2 must not disturb s3
  assert.equal(ctrl.settle('t1', s1, false, true, true), false);
  assert.equal(ctrl.isHeld('t1'), true);
  assert.equal(ctrl.settle('t1', s2, true, false, true), false);
  assert.equal(ctrl.isHeld('t1'), true);

  // Latest s3 settles ok
  assert.equal(ctrl.settle('t1', s3, true, true, false), true);
  assert.equal(ctrl.isHeld('t1'), true);

  // Untick (4) settles ok while data already shows task open -> restoring clears immediately
  const s4 = ctrl.begin('t1');
  ctrl.untick('t1');
  assert.equal(ctrl.heldPhase('t1'), 'restoring');
  assert.equal(ctrl.settle('t1', s4, true, false, true), true);
  assert.equal(ctrl.heldPhase('t1'), undefined);
  assert.equal(ctrl.activeTimers(), 0);
});
