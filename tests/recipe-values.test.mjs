import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { example } from '../src/modules/playground/guide.ts';
import { checkRecipe } from '../src/modules/playground/recipe.ts';
import { body, bodyShapes } from '../src/modules/playground/body.ts';
import {
  bodyMarks,
  boardColumns,
  colorOf,
  compare,
  localDay,
  runActions,
  sliderCommit,
  sampleEntries,
  daysLeft, daysOf, fieldText, groupsOf, select, sharesOf, sorted,
  startState,
  textOf,
  valueOf,
} from '../src/modules/playground/values.ts';

function makeContext(recipe, entries, state, now) {
  return { recipe, entries, state: state ?? startState(recipe), now };
}

const interactive = {
  ...example,
  state: [{ id: 'level', name: 'Level', type: 'number', start: 0 }, { id: 'picked', name: 'Picked', type: 'text', start: '' }],
  data: [{ id: 'cards', name: 'Cards', fields: [
    { id: 'title', name: 'Title', type: 'text' },
    { id: 'stage', name: 'Stage', type: 'choice', choices: ['To do', 'Doing', 'Done'] },
  ] }],
};
const board = { part: 'board', name: 'Stages', of: 'cards', column: 'stage', title: 'title' };

test('sliders, switches and boards reject invalid ranges, options and column fields', () => {
  const check = (view, overrides) => checkRecipe({ ...interactive, view, ...overrides });
  const slider = { part: 'slider', name: 'Level', state: 'level', min: 0, max: 1, step: 0.1, style: 'dial' };
  assert.equal(check(slider).ok, true);
  for (const range of [{ max: 0 }, { max: -1 }, { step: 0 }, { step: 0.3 }, { step: 0.0001 }, { min: 0.1 }]) {
    assert.equal(check({ ...slider, ...range }).ok, false);
  }

  const choice = { part: 'choice', name: 'Choice', state: 'picked', options: ['A', 'B'] };
  assert.equal(check(choice).ok, true);
  for (const options of [['A'], ['A', 'A'], ['A', 'B', 'C', 'D', 'E', 'F', 'G']]) {
    assert.equal(check({ ...choice, options }).ok, false);
  }
  assert.equal(check(choice, { state: [{ ...interactive.state[1], start: 'C' }] }).ok, false);

  assert.equal(check(board).ok, true);
  assert.equal(check({ ...board, column: 'title' }).ok, false);
  for (const choices of [['A'], ['A', 'A'], ['A', 'B', 'C', 'D', 'E', 'F']]) {
    const data = structuredClone(interactive.data);
    data[0].fields[1].choices = choices;
    assert.equal(check(board, { data }).ok, false);
  }
});

test('random picks skip the current result when alternatives exist and leave an empty source alone', () => {
  const action = { do: 'pick_random', from: 'cards', field: 'title', state: 'picked' };
  const rows = ['A', 'A', 'B', 'C'].map((title, id) => ({ id: String(id), collection: 'cards', values: { title }, created_at: '' }));
  const now = new Date();
  const pick = (rows, picked, random) => runActions(makeContext(interactive, rows, { picked }, now), [action], random).state.picked;
  assert.equal(pick(rows, 'A', () => 0), 'B');
  assert.equal(pick(rows, 'A', () => 0.99), 'C');
  assert.equal(pick(rows.slice(0, 1), 'A', () => 0), 'A');
  assert.equal(pick([], 'B', () => assert.fail('Empty choices should not use randomness')), 'B');
});

test('a pick reveals and celebrates a result only when there is an option', () => {
  const actions = [{ do: 'pick_random', from: 'cards', field: 'title', state: 'picked' }, { do: 'celebrate' }];
  const now = new Date();
  const empty = runActions(makeContext(interactive, [], undefined, now), actions);
  assert.deepEqual([empty.celebrate, empty.picks], [false, []]);
  const rows = [{ id: '1', collection: 'cards', values: { title: 'A' }, created_at: '' }];
  const picked = runActions(makeContext(interactive, rows, undefined, now), actions, () => 0);
  assert.deepEqual([picked.celebrate, picked.picks, picked.state.picked], [true, ['picked'], 'A']);
});

test('a slider interrupted by a lock retains its draft until it can commit', () => {
  const queued = sliderCommit(0, true, false);
  assert.deepEqual(queued, { pending: 0, value: undefined });
  assert.deepEqual(sliderCommit(queued.pending, false, true), { pending: undefined, value: 0 });
  assert.deepEqual(sliderCommit(5, false, false), { pending: undefined, value: undefined });
});

test('a board keeps unassigned cards in its first column in saved order', () => {
  const rows = [{ stage: 'To do' }, {}, { stage: 'Done' }, { stage: null }]
    .map((values, id) => ({ id: String(id), collection: 'cards', values, created_at: '' }));
  const columns = boardColumns(makeContext(interactive, rows, undefined, new Date()), board);
  assert.deepEqual(columns.map(({ label, entries }) => [label, entries.map(({ id }) => id)]),
    [['To do', ['0', '1', '3']], ['Doing', []], ['Done', ['2']]]);
});

test('body marks use groups and case, ignore unknown names and keep the first matching colour', () => {
  const names = [...new Set(body.map(({ muscle }) => muscle))];
  assert.deepEqual(bodyShapes, names.map(muscle => ({
    muscle, d: body.filter(part => part.muscle === muscle).map(part => part.d).join(' '),
  })));
  const recipe = structuredClone(example);
  recipe.data[0].fields.push({ id: 'muscle', name: 'Muscle', type: 'text' });
  const rows = ['UPPER BACK', 'back', 'arms', 'Legs', 'Core', 'Rest', 'Neck', 'Chest'].map((muscle, index) => ({
    id: String(index), collection: 'drinks', values: { muscle, glasses: index, day: '2026-12-31' }, created_at: '',
  }));
  const context = makeContext(recipe, rows, undefined, new Date());
  const colors = bodyMarks(context, [
    { of: 'drinks', muscle: 'muscle', color: 'accent', where: [{ field: 'glasses', is: 'equal', value: 0 }] },
    { of: 'drinks', muscle: 'muscle', color: 'danger', where: [{ field: 'glasses', is: 'less', value: 7 }] },
  ]);
  assert.deepEqual(Object.fromEntries(colors), {
    'Upper back': 'accent', Traps: 'danger', 'Lower back': 'danger',
    Biceps: 'danger', Triceps: 'danger', Forearms: 'danger',
    Quads: 'danger', Hamstrings: 'danger', Calves: 'danger', 'Inner thighs': 'danger', Glutes: 'danger',
    Abs: 'danger', Obliques: 'danger',
  });
});

test('body parts check the muscle field, filter and pick state', () => {
  const recipe = structuredClone(example);
  const mark = { of: 'drinks', muscle: 'glasses', color: 'accent' };
  recipe.view = { part: 'body', name: 'Muscles', marks: [mark], pick: 'goal' };
  assert.match(checkRecipe(recipe).problems.join(' '), /goal.*must be a text.*glasses.*text or choice/);
  delete recipe.view.pick;
  recipe.data[0].fields.push({ id: 'muscle', name: 'Muscle', type: 'choice', choices: ['Rest'] });
  mark.muscle = 'muscle';
  assert.match(checkRecipe(recipe).problems.join(' '), /muscle.*needs at least one.*Chest.*Back.*Arms.*Legs.*Core/);
  recipe.data[0].fields.at(-1).choices.push('aRmS');
  mark.where = [{ field: 'missing', is: 'today' }];
  assert.match(checkRecipe(recipe).problems.join(' '), /missing/);
  delete mark.where;
  assert.equal(checkRecipe(recipe).ok, true);
});

test('days and weeks around midnight, Sunday and a year change', () => {
  // Sunday 2026-01-04 23:59:30 local time: Monday-first week is 2025-12-29 .. 2026-01-04
  const sundayLate = new Date(2026, 0, 4, 23, 59, 30);
  const mondayEarly = new Date(2026, 0, 5, 0, 0, 1);

  const entries = [
    { id: '1', collection: 'drinks', values: { glasses: 1, day: '2025-12-28' }, created_at: '2025-12-28T12:00:00.000Z' },
    { id: '2', collection: 'drinks', values: { glasses: 2, day: '2025-12-29' }, created_at: '2025-12-29T12:00:00.000Z' },
    { id: '3', collection: 'drinks', values: { glasses: 3, day: '2026-01-01' }, created_at: '2026-01-01T12:00:00.000Z' },
    { id: '4', collection: 'drinks', values: { glasses: 4, day: '2026-01-04' }, created_at: '2026-01-04T12:00:00.000Z' },
    { id: '5', collection: 'drinks', values: { glasses: 5, day: '2026-01-05' }, created_at: '2026-01-05T12:00:00.000Z' },
    { id: '6', collection: 'drinks', values: { glasses: 6, day: new Date(2026, 0, 4, 0, 0, 5).toISOString() }, created_at: '2026-01-04T12:01:00.000Z' },
  ];

  const ctxSun = makeContext(example, entries, undefined, sundayLate);
  assert.deepEqual(select(ctxSun, 'drinks', [{ field: 'day', is: 'today' }]).map(e => e.id), ['4', '6']);
  assert.deepEqual(select(ctxSun, 'drinks', [{ field: 'day', is: 'this_week' }]).map(e => e.id), ['2', '3', '4', '6']);

  assert.deepEqual(select(ctxSun, 'drinks', [{ field: 'day', is: 'this_month' }]).map(e => e.id), ['3', '4', '5', '6']);

  const lastDays = value => select(ctxSun, 'drinks', [{ field: 'day', is: 'last_days', value }]).map(e => e.id);
  assert.deepEqual([lastDays(1), lastDays(4), lastDays(7)], [['4', '6'], ['3', '4', '6'], ['2', '3', '4', '6']]);
  const filtered = value => checkRecipe({ ...example, view: { part: 'list', of: 'drinks', title: 'glasses', where: [{ field: 'day', is: 'last_days', value }] } }).ok;
  assert.deepEqual([7, 0, 'x', undefined].map(filtered), [true, false, false, false]);

  const ctxMon = makeContext(example, entries, undefined, mondayEarly);
  assert.deepEqual(select(ctxMon, 'drinks', [{ field: 'day', is: 'today' }]).map(e => e.id), ['5']);
  assert.deepEqual(select(ctxMon, 'drinks', [{ field: 'day', is: 'this_week' }]).map(e => e.id), ['5']);
});

test('type changes: mismatched stored values count as null and kept state is checked', () => {
  const checked = checkRecipe(example);
  assert.equal(checked.ok, true);

  assert.deepEqual(startState(example, { goal: 12 }), { goal: 12 });
  assert.deepEqual(startState(example, { goal: 'not-a-number' }), { goal: 8 });
  assert.deepEqual(startState(example, { goal: null }), { goal: 8 });

  const now = new Date(2026, 5, 10, 12, 0, 0);
  const entries = [
    { id: 'a', collection: 'drinks', values: { glasses: 'bad', day: '2026-06-10' }, created_at: '2026-06-10T10:00:00.000Z' },
    { id: 'b', collection: 'drinks', values: { glasses: 3, day: '2026-06-10' }, created_at: '2026-06-10T11:00:00.000Z' },
  ];
  const ctx = makeContext(example, entries, undefined, now);
  assert.equal(valueOf(ctx, { calculate: 'sum', of: 'drinks', field: 'glasses' }), 3);
  assert.equal(valueOf(ctx, { calculate: 'average', of: 'drinks', field: 'glasses' }), 3);
});

test('weekday offsets cross the week and month ends in local time', () => {
  const weekday = { today: 'weekday' };
  const sunday = makeContext(example, [], undefined, new Date(2026, 4, 31, 23, 59));
  const monday = makeContext(example, [], undefined, new Date(2026, 5, 1, 0, 1));
  assert.equal(valueOf(sunday, weekday), 'Sunday');
  assert.equal(valueOf(sunday, { ...weekday, plus: 1 }), 'Monday');
  assert.equal(valueOf(monday, { ...weekday, plus: -1 }), 'Sunday');
});

test('days since uses the newest qualifying date through today', () => {
  const now = new Date(2026, 5, 10, 12);
  const entries = ['2026-06-12', '2026-06-07', '2026-06-01', '2026-06-10'].map((day, index) => ({
    id: String(index), collection: 'drinks', values: { day, glasses: index }, created_at: now.toISOString(),
  }));
  const since = { days_since: 'drinks', field: 'day' };
  assert.equal(valueOf(makeContext(example, entries, undefined, now), since), 0);
  assert.equal(valueOf(makeContext(example, entries, undefined, now), {
    ...since, where: [{ field: 'glasses', is: 'less', value: 3 }],
  }), 3);
  assert.equal(valueOf(makeContext(example, entries.slice(0, 1), undefined, now), since), null);
  assert.equal(valueOf(makeContext(example, [], undefined, now), since), null);
});

test('weekday conditions and weeks explain incompatible choices', () => {
  const recipe = structuredClone(example);
  recipe.data[0].fields.push({ id: 'weekday', name: 'Weekday', type: 'choice', choices: ['Monday'] });
  const condition = { field: 'weekday', is: 'equal', value: { today: 'weekday', plus: 1 } };
  recipe.view = { part: 'list', of: 'drinks', title: 'glasses', where: [condition] };
  assert.match(checkRecipe(recipe).problems.join(' '), /weekday.*all seven English weekday names/);
  recipe.view = { part: 'week', name: 'Plan', of: 'drinks', title: 'glasses', weekday: 'weekday' };
  assert.match(checkRecipe(recipe).problems.join(' '), /weekday.*choice field with exactly the seven English weekday names/);
  const choices = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  recipe.data[0].fields.at(-1).choices = choices;
  assert.match(checkRecipe(recipe).problems.join(' '), /weekday.*must be required for a week part/);
  recipe.data[0].fields.at(-1).required = true;
  for (const sample of recipe.data[0].samples) sample.weekday = 'Monday';
  assert.equal(checkRecipe(recipe).ok, true);
  const rows = choices.map(weekday => ({ id: weekday, collection: 'drinks', values: { weekday }, created_at: '' }));
  const sunday = makeContext(recipe, rows, undefined, new Date(2026, 4, 31, 23, 59));
  assert.deepEqual(select(sunday, 'drinks', [condition]).map(row => row.id), ['Monday']);
  recipe.view = { part: 'list', of: 'drinks', title: 'glasses', where: [{ ...condition, field: 'day', is: 'last_days' }] };
  assert.match(checkRecipe(recipe).problems.join(' '), /last_days needs a whole number/);
});

test('empty data, null comparisons and formatting', () => {
  const now = new Date(2026, 5, 10, 12, 0, 0);
  const ctx = makeContext(example, [], undefined, now);

  assert.equal(valueOf(ctx, { calculate: 'sum', of: 'drinks', field: 'glasses' }), 0);
  assert.equal(valueOf(ctx, { calculate: 'average', of: 'drinks', field: 'glasses' }), null);
  assert.equal(valueOf(ctx, { calculate: 'lowest', of: 'drinks', field: 'glasses' }), null);
  assert.equal(valueOf(ctx, { calculate: 'highest', of: 'drinks', field: 'glasses' }), null);
  assert.equal(valueOf(ctx, { calculate: 'latest', of: 'drinks', field: 'glasses' }), null);

  assert.equal(compare(null, 'more', 0), false);
  assert.equal(compare(null, 'less', 0), false);
  assert.equal(compare(0, 'more', null), false);
  assert.equal(compare(0, 'less', null), false);

  assert.equal(textOf(ctx, ['Avg: ', { calculate: 'average', of: 'drinks', field: 'glasses' }]), 'Avg: ');
  assert.equal(colorOf(ctx, 'accent'), 'var(--accent)');
  assert.equal(colorOf(ctx, 'none'), 'transparent');
  assert.equal(colorOf(ctx, '#123456'), '#123456');

  const samples = sampleEntries(example, now);
  assert.equal(samples.length, 2);
  assert.equal(samples[0].id, 'sample:drinks:0');
  assert.equal(samples[0].values.day, localDay(now));
});

test('runActions applies state in order, resolves today and keeps add_to finite', () => {
  const now = new Date(2026, 0, 1, 9, 0, 0);
  const ctx = makeContext(example, [], { goal: 8 }, now);

  const res = runActions(ctx, [
    { do: 'add_to', state: 'goal', amount: 2 },
    { do: 'add_entry', to: 'drinks', values: { glasses: { state: 'goal' }, day: 'today' } },
  ]);

  assert.equal(res.state.goal, 10);
  assert.equal(ctx.state.goal, 8);
  assert.deepEqual(res.add, [{ collection: 'drinks', values: { glasses: 10, day: '2026-01-01' } }]);

  const overflow = runActions(makeContext(example, [], { goal: Number.MAX_VALUE }, now), [
    { do: 'add_to', state: 'goal', amount: Number.MAX_VALUE },
  ]);
  assert.equal(overflow.state.goal, Number.MAX_VALUE);
});

test('5,000 entries evaluate under 50 ms', () => {
  const now = new Date(2026, 5, 10, 12, 0, 0);
  const entries = [];
  for (let i = 0; i < 5_000; i++) {
    entries.push({
      id: `e${i}`,
      collection: 'drinks',
      values: { glasses: (i % 5) + 1, day: i % 2 === 0 ? '2026-06-10' : '2026-06-09' },
      created_at: new Date(now.getTime() - (5_000 - i) * 1000).toISOString(),
    });
  }
  const ctx = makeContext(example, entries, undefined, now);
  const where = [{ field: 'day', is: 'today' }];

  const t0 = performance.now();
  const count = valueOf(ctx, { count: 'drinks', where });
  const sum = valueOf(ctx, { calculate: 'sum', of: 'drinks', field: 'glasses', where });
  const avg = valueOf(ctx, { calculate: 'average', of: 'drinks', field: 'glasses', where });
  const latest = valueOf(ctx, { calculate: 'latest', of: 'drinks', field: 'glasses', where });
  const elapsed = performance.now() - t0;

  assert.equal(count, 2500);
  assert.equal(sum, 7500);
  assert.equal(avg, 3);
  assert.equal(latest, 4);
  assert.ok(elapsed < 50, `Expected < 50ms, took ${elapsed.toFixed(1)}ms`);
});

test('shares add up to the whole, whatever is stored', () => {
  const now = new Date(2026, 0, 4, 12);
  const entry = (glasses, day, index) => ({ id: String(index), collection: 'drinks', values: { glasses, day }, created_at: now.toISOString() });
  const names = { blank: 'Blank', rest: 'Rest' };
  const whole = { of: 'drinks', by: 'day', field: 'glasses' };
  const mixed = makeContext(example, [[3, '2026-01-01'], [1, '2026-01-02'], [-5, '2026-01-02'], [null, '2026-01-03'], [4, undefined]].map(([g, d], i) => entry(g, d, i)), undefined, now);
  const { total, shares } = sharesOf(mixed, whole, names);
  assert.equal(total, 8);
  assert.deepEqual(shares.map(({ label, share }) => [label, share]), [['Blank', 0.5], ['2026-01-01', 0.375], ['2026-01-02', 0.125]]);
  assert.deepEqual(sharesOf(makeContext(example, [], undefined, now), whole, names).shares, []);

  const many = makeContext(example, Array.from({ length: 12 }, (_, index) => entry(1, `2026-01-${String(index + 1).padStart(2, '0')}`, index)), undefined, now);
  const grouped = sharesOf(many, { of: 'drinks', by: 'day' }, names).shares;
  assert.equal(grouped.length, 8);
  assert.deepEqual(grouped.at(-1), { key: 'rest', label: 'Rest', value: 5, share: 5 / 12 });

  // Close numbers stay apart, an own "Blank" is not the missing one, and huge numbers keep their shares.
  const named = structuredClone(example);
  Object.assign(named.data[0].fields.find(({ id }) => id === 'day'), { type: 'text' });
  const numbers = makeContext(named, [entry(1.001, 'Blank', 1), entry(1.002, null, 2)], undefined, now);
  assert.equal(sharesOf(numbers, { of: 'drinks', by: 'glasses' }, names).shares.length, 2);
  assert.equal(sharesOf(numbers, { of: 'drinks', by: 'day' }, names).shares.length, 2);
  const huge = makeContext(named, [entry(1e308, 'a', 1), entry(1e308, 'b', 2)], undefined, now);
  assert.deepEqual(sharesOf(huge, whole, names).shares.map(({ share }) => share), [0.5, 0.5]);
});

test('day squares cover whole weeks up to today, also over a year and clock change', () => {
  const entry = (glasses, day, index) => ({ id: String(index), collection: 'drinks', values: { glasses, day }, created_at: '2026-01-01T12:00:00.000Z' });
  const entries = [[8, '2025-12-31'], [1, '2026-01-02'], [2, '2026-01-02'], [5, '2025-12-21'], [-3, '2026-01-01'], [4, null], [100, '2026-01-03'], [9, 'Dec 30, 2025']].map(([g, d], i) => entry(g, d, i));
  const friday = new Date(2026, 0, 2, 23, 59);
  const days = daysOf(makeContext(example, entries, undefined, friday), { of: 'drinks', day: 'day', field: 'glasses', weeks: 2 });
  assert.equal(days.length, 14);
  assert.deepEqual([days[0].day, days[13].day], ['2025-12-22', '2026-01-04']);
  assert.deepEqual(days.filter(({ level }) => level).map(({ day, value, level }) => [day, value, level]), [['2025-12-31', 8, 4], ['2026-01-02', 3, 2]]);
  assert.deepEqual(days.filter(({ future }) => future).map(({ day }) => day), ['2026-01-03', '2026-01-04']);

  for (const now of [new Date(2026, 2, 30, 0, 5), new Date(2026, 10, 2, 0, 5)]) {
    const long = daysOf(makeContext(example, [], undefined, now), { of: 'drinks', day: 'day', weeks: 26 });
    assert.equal(new Set(long.map(({ day }) => day)).size, 182);
    assert.ok(long.every(({ level }) => level === 0));
  }
});

test('entries are sorted by a field, without a value last, and days are counted over clock changes', () => {
  const now = new Date(2026, 2, 7, 23, 50);
  const entries = [[2, '2026-05-01'], [10, null], [null, '2026-03-01'], [1, '2026-03-08']]
    .map(([glasses, day], index) => ({ id: String(index), collection: 'drinks', values: { glasses, day }, created_at: now.toISOString() }));
  const context = makeContext(example, entries, undefined, now);
  const order = (by, order) => sorted(context, 'drinks', entries, { by, order }).map(({ id }) => id).join('');
  assert.deepEqual([order('day', 'up'), order('day', 'down'), order('glasses', 'up'), order('glasses', 'down')], ['2301', '0321', '3012', '1032']);
  const times = [17, 9].map((hour, index) => ({ ...entries[0], id: String(index), values: { glasses: 1, day: new Date(2026, 2, 7, hour).toISOString() } }));
  assert.deepEqual(sorted(context, 'drinks', times, { by: 'day', order: 'up' }).map(({ id }) => id), ['1', '0']);
  assert.deepEqual(['2026-03-08', '2026-03-07', '2026-03-01', '2026-11-02', null].map(day => daysLeft(context, day)), [1, 0, -6, 240, null]);
});

test('groups have their own average, and dates are written in words', () => {
  const now = new Date(2026, 0, 4, 12);
  const entries = [[4, '2026-01-01'], [-1, '2026-01-02'], [8, '2026-01-01'], [null, '2026-01-01'], [3, null]]
    .map(([glasses, day], index) => ({ id: String(index), collection: 'drinks', values: { glasses, day }, created_at: now.toISOString() }));
  const context = makeContext(example, entries, undefined, now);
  const groups = rest => groupsOf(context, { of: 'drinks', by: 'day', ...rest }, 'Blank').map(({ label, value }) => [label, value]);
  assert.deepEqual(groups({ calculate: 'average', field: 'glasses' }), [['Jan 1, 2026', 6], ['Blank', 3], ['Jan 2, 2026', -1]]);
  assert.deepEqual(groups({ calculate: 'count' })[0], ['Jan 1, 2026', 3]);
  assert.equal(fieldText(context, 'drinks', 'glasses', 1234.5), '1,234.5');
  const timed = [9, 17].map(hour => new Date(2026, 0, 2, hour).toISOString());
  const sameDay = makeContext(example, timed.map((day, index) => ({ ...entries[0], id: String(index), values: { glasses: 1, day } })), undefined, now);
  assert.deepEqual(groupsOf(sameDay, { of: 'drinks', by: 'day', calculate: 'count' }, 'Blank').map(({ value }) => value), [2]);
  assert.match(fieldText(context, 'drinks', 'day', timed[0]), /^Jan 2, 2026, 9:00/);
  const part = rest => checkRecipe({ ...example, view: { part: 'groups', name: 'A', of: 'drinks', by: 'day', ...rest } }).ok;
  assert.deepEqual([part({ calculate: 'count' }), part({ calculate: 'average' }), part({ calculate: 'count', field: 'glasses' })], [true, false, false]);
});

test('calendar weeks stay Monday through Sunday across clock changes and New Year', () => {
  const previousZone = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  try {
    for (const { now, dates } of [
      { now: new Date(2026, 2, 9, 0, 15), dates: ['2026-03-01', '2026-03-02', '2026-03-08', '2026-03-09', '2026-03-15', '2026-03-16'] },
      { now: new Date(2027, 0, 1, 0, 15), dates: ['2026-12-20', '2026-12-21', '2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04'] },
    ]) {
      const entries = dates.map(day => ({ id: day, collection: 'drinks', values: { day }, created_at: '' }));
      const context = makeContext(example, entries, undefined, now);
      assert.deepEqual(select(context, 'drinks', [{ field: 'day', is: 'last_week' }]).map(row => row.id), dates.slice(1, 3));
      assert.deepEqual(select(context, 'drinks', [{ field: 'day', is: 'this_week' }]).map(row => row.id), dates.slice(3, 5));
    }
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

test('mode returns a unique most frequent choice and leaves ties open', () => {
  const mode = { calculate: 'mode', of: 'cards', field: 'stage' };
  const now = new Date();
  const result = stages => valueOf(makeContext(interactive, stages.map((stage, index) => ({
    id: String(index), collection: 'cards', values: { stage }, created_at: '',
  })), undefined, now), mode);
  assert.equal(result(['Done', 'To do', 'Done', 'Doing', 'invalid']), 'Done');
  assert.equal(result(['Done', 'To do', 'To do', 'Done']), null);
  assert.equal(result([]), null);
});
