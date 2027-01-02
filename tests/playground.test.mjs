import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { moduleDatabase } from '../src/core/database.ts';
import { gateway } from '../src/core/gateway.ts';
import { register } from '../src/shared/modules.ts';
import contracts from '../src/modules/playground/contracts.ts';
import handlers, { migrations } from '../src/modules/playground/core.ts';
import { examples } from '../src/modules/playground/examples.ts';
import { example } from '../src/modules/playground/guide.ts';
import { checkRecipe } from '../src/modules/playground/recipe.ts';

import { source as tasks } from '../src/modules/tasks/core.ts';
import { source as notes } from '../src/modules/notes/core.ts';
import { source as reminders } from '../src/modules/reminders/core.ts';

const sources = Object.entries({ tasks, notes, reminders })
  .map(([id, { fields }]) => ({ id, name: `Your ${id}`, fields }));

function setup(t) {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  connection.exec('PRAGMA foreign_keys = ON');
  const database = moduleDatabase(connection, 'playground');
  for (const migration of migrations) database.exec(migration);
  const operations = register('playground', contracts, handlers);
  const signal = new AbortController().signal;
  function run(name, input = null) {
    const operation = operations.find(item => item.name === `playground.${name}`);
    return operation.output.parse(operation.run(operation.input.parse(input), { database, signal, sources }));
  }
  return { run, operations, database, signal, connection };
}

const change = edit => { const recipe = structuredClone(example); edit(recipe); return recipe; };
const draftOf = (run, recipe, id = null) => {
  const result = run('draft', { id, recipe });
  assert.equal(result.saved, true, JSON.stringify(result));
  return result.id;
};
const moodGarden = examples.find(recipe => recipe.title === 'Mood Garden');
const drink = { glasses: 1, day: '2026-12-31' };

test('the example follows its own format', () => {
  assert.deepEqual(checkRecipe(example), { ok: true, recipe: example });
});

test('a recipe accepts only the none frame when frame is specified', () => {
  const recipe = { ...example, frame: 'none' };
  assert.deepEqual(checkRecipe(recipe), { ok: true, recipe });
  assert.equal(checkRecipe({ ...recipe, frame: 'soft' }).ok, false);
});

test('a recipe with mistakes is refused in words and never stored', t => {
  const { run } = setup(t);
  for (const [recipe, problem] of [
    [change(recipe => { recipe.view = { part: 'script', code: 'alert(1)' }; }), /discriminator/],
    [change(recipe => { recipe.view.parts[0].shapes[0].d = 'url(https://example.com)'; }), /view\.parts\.0/],
    [change(recipe => { recipe.view.parts[0].shapes[0].fill = 'url(#x)'; }), /fill/],
    [change(recipe => { recipe.view.parts[0].shapes[0].onclick = 'x'; }), /onclick/],
    [change(recipe => { recipe.view.parts[2].state = 'missing'; }), /no state "missing"/],
    [change(recipe => { recipe.data[0].samples[0].glasses = 'two'; }), /must be a number/],
    [change(recipe => { recipe.data[0].samples[0].day = '2026-02-30'; }), /must be a date/],
    [change(recipe => { recipe.view.parts[0].shapes[0].d = 'Z'; }), /view\.parts\.0/],
    [change(recipe => { recipe.view.parts[0].shapes[0].d = 'M0 0 L1000000 1'; }), /view\.parts\.0/],
    [change(recipe => { recipe.view.parts[0].shapes[0].press[0].values = { glasses: 'two' }; }), /must be a number[\s\S]*required field "day"/],
    [change(recipe => { recipe.data[0].fields[0].id = 'constructor'; }), /data\.0/],
  ]) {
    const result = run('draft', { id: null, recipe });
    assert.equal(result.saved, false);
    assert.match(result.problems.join('\n'), problem);
  }
  let nested = { part: 'text', text: 'x' };
  for (let level = 0; level < 3_000; level++) nested = { part: 'row', parts: [nested] };
  assert.match(checkRecipe({ ...example, view: nested }).problems[0], /deeper/);
  assert.deepEqual(run('list'), []);
});

test('a new draft with a hardly visible button is refused, a stored widget never is', t => {
  const { run, connection } = setup(t);
  const draw = (look, title = 'Board') => ({ ...example, title, view: { part: 'drawing', name: 'Board', width: 100, height: 100, shapes: [
    { shape: 'circle', x: 50, y: 50, r: 10, name: 'Dot', press: [{ do: 'set', state: example.state[0].id, to: null }], ...look },
  ] } });
  const faint = { fill: 'subtle' };
  for (const look of [faint, { fill: { rules: [{ if: 1, is: 'equal', than: 2, color: 'accent' }], otherwise: 'card' } }]) {
    const answer = run('draft', { id: null, recipe: draw(look) });
    assert.equal(answer.saved, false);
    assert.match(answer.problems[0], /hardly visible/);
  }
  const stored = run('draft', { id: null, recipe: draw({ fill: 'shade' }) });
  assert.equal(run('draft', { id: null, recipe: draw({ fill: 'card', stroke: 'text' }) }).saved, true);

  // A widget from before this rule stays readable and can still be changed.
  connection.prepare('UPDATE playground_widgets SET draft = ? WHERE id = ?').run(JSON.stringify(draw(faint)), stored.id);
  assert.ok(run('list').some(({ title }) => title === 'Board'));
  assert.equal(run('draft', { id: stored.id, recipe: draw(faint, 'New title') }).saved, true);
});

test('a draft reaches Home only as the user saw it, and can be undone', t => {
  const { run } = setup(t);
  const id = draftOf(run, example);
  assert.deepEqual(run('home'), []);
  const second = change(recipe => { recipe.title = 'Water'; });
  draftOf(run, second, id);
  assert.throws(() => run('add_to_home', { id, recipe: example }), /draft has changed/);
  run('add_to_home', { id, recipe: second });
  draftOf(run, change(recipe => { recipe.title = 'Worse'; }), id);
  assert.equal(run('home')[0].recipe.title, 'Water');
  assert.equal(run('list')[0].changed, true);
  assert.equal(run('undo', { id }), true);
  assert.equal(run('undo', { id }), true);
  assert.equal(run('undo', { id }), false);
  assert.equal(run('read', { id }).recipe.title, 'Water today');
});

test('saved values survive a removed field and go only when deleted for good', t => {
  const { run, connection } = setup(t);
  const other = draftOf(run, example);
  const id = draftOf(run, change(recipe => { recipe.data[0].fields.push({ id: 'note', name: 'Note', type: 'text' }); }));
  run('add_to_home', { id, recipe: run('read', { id }).recipe });
  run('add_entry', { id, collection: 'drinks', values: { ...drink, note: 'tea' } });
  draftOf(run, example, id);
  run('add_to_home', { id, recipe: example });
  const [entry] = run('entries', { id });
  assert.equal(entry.values.note, 'tea');
  run('edit_entry', { id, entry: entry.id, values: { glasses: 3 } });
  assert.deepEqual(run('entries', { id })[0].values, { ...drink, glasses: 3, note: 'tea' });
  const retyped = run('draft', { id, recipe: change(recipe => { recipe.data[0].fields[0].type = 'text'; recipe.view = { part: 'text', text: '' }; recipe.data[0].samples = []; }) });
  assert.equal(retyped.saved, false);
  assert.match(retyped.problems[0], /new field id/);
  assert.throws(() => run('add_entry', { id, collection: 'drinks', values: { ...drink, note: 'x' } }), /no field/);
  assert.throws(() => run('add_entry', { id, collection: 'drinks', values: { glasses: 1, day: 'today' } }), /real date/);
  assert.throws(() => run('add_entry', { id, collection: 'drinks', values: { day: '2026-12-31' } }), /required/);
  assert.throws(() => run('edit_entry', { id: other, entry: entry.id, values: { glasses: 9 } }), /does not exist/);
  assert.throws(() => run('remove_entry', { id: other, entry: entry.id }), /does not exist/);
  run('delete_forever', { id });
  assert.deepEqual(run('list').map(item => item.id), [other]);
  for (const table of ['entries', 'undo']) {
    assert.equal(connection.prepare(`SELECT count(*) AS count FROM playground_${table}`).get().count, 0);
  }
});

test('only new Home data gets kept samples, in sample order', t => {
  const { run } = setup(t);
  const plan = change(recipe => {
    recipe.data[0].keep_samples = true;
    recipe.data[0].samples = [3, 1, 2].map(glasses => ({ ...drink, glasses }));
  });
  const id = draftOf(run, plan);
  const add = (recipe = plan) => run('add_to_home', { id, recipe });
  const entries = () => run('entries', { id });
  assert.deepEqual(entries(), []);
  add();
  const first = entries();
  assert.deepEqual(first.map(entry => entry.values.glasses), [3, 1, 2]);
  add();
  assert.deepEqual(entries(), first);

  const withoutData = { ...plan, data: [], view: { part: 'text', text: '' } };
  draftOf(run, withoutData, id);
  add(withoutData);
  assert.equal(run('undo', { id }), true);
  add();
  assert.deepEqual(entries(), first);
  for (const entry of first) run('remove_entry', { id, entry: entry.id });
  add();
  assert.deepEqual(entries(), []);
  draftOf(run, withoutData, id);
  add(withoutData);
  assert.equal(run('undo', { id }), true);
  add();
  assert.deepEqual(entries(), []);

  const existing = draftOf(run, example);
  run('add_to_home', { id: existing, recipe: example });
  draftOf(run, plan, existing);
  run('add_to_home', { id: existing, recipe: plan });
  assert.deepEqual(run('entries', { id: existing }), []);
});

test('kept samples need content and real dates and must fit the entry limit', () => {
  const kept = change(recipe => { recipe.data[0].keep_samples = true; });
  assert.match(checkRecipe(kept).problems.join(' '), /real date.*today.*keep_samples/);
  kept.data[0].samples = [];
  assert.match(checkRecipe(kept).problems.join(' '), /needs samples.*keep_samples/);
  const notes = ['a', 'b', 'c', 'd', 'e'];
  kept.data[0].fields.push(...notes.map(id => ({ id, name: id, type: 'text' })));
  kept.data[0].samples = [{ ...drink, ...Object.fromEntries(notes.map(id => [id, 'x'.repeat(1_800)])) }];
  assert.match(checkRecipe(kept).problems.join(' '), /kept sample.*drinks.*too large.*8192/);
  delete kept.data[0].keep_samples;
  assert.equal(checkRecipe(kept).ok, true);
});

test('an undone draft cannot give saved values another type', t => {
  const { run } = setup(t);
  const typed = type => change(recipe => { recipe.data[0].fields.push({ id: 'note', name: 'Note', type }); });
  const id = draftOf(run, typed('yesno'));
  draftOf(run, typed('text'), id);
  run('add_to_home', { id, recipe: typed('text') });
  run('undo', { id });
  assert.throws(() => run('add_to_home', { id, recipe: typed('yesno') }), /new field id/);
  // Also when the field was away for a while.
  draftOf(run, example, id);
  run('add_to_home', { id, recipe: example });
  assert.match(run('draft', { id, recipe: typed('number') }).problems[0], /new field id/);
  assert.equal(run('draft', { id, recipe: typed('text') }).saved, true);
});

test('an entry can be deleted after its collection leaves the recipe', t => {
  const { run } = setup(t);
  const id = draftOf(run, example);
  run('add_to_home', { id, recipe: example });
  run('add_entry', { id, collection: 'drinks', values: drink });
  const [entry] = run('entries', { id });
  const next = { ...example, data: [], view: { part: 'text', text: 'No collection' } };
  draftOf(run, next, id);
  run('add_to_home', { id, recipe: next });
  run('remove_entry', { id, entry: entry.id });
  assert.deepEqual(run('entries', { id }), []);
});

test('a damaged recipe does not hide the other widgets', t => {
  const { run, connection } = setup(t);
  const ids = [draftOf(run, example), draftOf(run, example)];
  for (const id of ids) run('add_to_home', { id, recipe: example });
  connection.prepare("UPDATE playground_widgets SET recipe = '{' WHERE id = ?").run(ids[0]);
  assert.deepEqual(run('home').map(item => item.id), [ids[1]]);
});

test('an assistant with every permission cannot add to Home, undo or delete for good', async t => {
  const { run, operations, database, signal } = setup(t);
  const tools = gateway({
    operations: operations.map(operation => ({ ...operation, run: input => operation.run(input, { database, signal, sources }) })),
    permissions: { isGranted: () => true, set() {} },
    profile: { signal },
  });
  assert.deepEqual(tools.tools().map(({ name }) => name).sort(), [
    'playground_add_entry', 'playground_draft', 'playground_edit_entry', 'playground_entries', 'playground_format',
    'playground_list', 'playground_read', 'playground_remove_entry',
  ]);
  const { id } = await tools.call('playground_draft', { id: null, recipe: example }, signal);
  for (const [name, input] of [['add_to_home', { id, recipe: example }], ['delete_forever', { id }], ['undo', { id }], ['keep_state', { id, state: {} }]]) {
    await assert.rejects(tools.call(`playground_${name}`, input, signal), { code: 'UNKNOWN_TOOL' });
    await assert.rejects(tools.call(`playground.${name}`, input, signal), { code: 'UNKNOWN_TOOL' });
  }
  assert.deepEqual(run('home'), []);
  const recipe = examples.find(item => item.title === "Today's progress");
  const linked = await tools.call('playground_draft', { id: null, recipe }, signal);
  run('add_to_home', { id: linked.id, recipe });
  assert.deepEqual(await tools.call('playground_read', { id: linked.id }, signal), { id: linked.id, recipe });
  assert.deepEqual(await tools.call('playground_entries', { id: linked.id }, signal), []);
  for (const name of ['sources', 'playground_sources', 'dashboard:sources']) {
    await assert.rejects(tools.call(name, ['tasks'], signal), { code: 'UNKNOWN_TOOL' });
  }
  const { guide, format } = await tools.call('playground_format', null, signal);
  assert.ok(guide.length + JSON.stringify(format).length < 29_500);
});

test('source recipes refuse writes, source-derived state and unknown fields', t => {
  const { run } = setup(t);
  for (const recipe of examples) assert.deepEqual(checkRecipe(recipe, sources), { ok: true, recipe });
  const recipe = examples.find(item => item.title === "Today's progress");
  for (const view of [
    { part: 'list', of: 'tasks', title: 'title', check: 'done' },
    { part: 'list', of: 'tasks', title: 'title', can_remove: true },
    { part: 'button', name: 'Set', press: [{ do: 'set', state: 'saved', to: { count: 'tasks' } }] },
    { part: 'form', to: 'tasks', fields: ['title'], button: 'Add' },
  ]) {
    assert.match(run('draft', { id: null, recipe: { ...recipe, view } }).problems.join(' '), /read only/);
  }
  assert.match(checkRecipe(recipe).problems.join(' '), /Unknown source/);
  assert.match(checkRecipe({ ...recipe, view: { part: 'list', of: 'tasks', title: 'secret' } }, sources)
    .problems.join(' '), /has no field "secret"/);
  const id = draftOf(run, recipe);
  run('add_to_home', { id, recipe });
  assert.throws(() => run('add_entry', { id, collection: 'tasks', values: { title: 'No' } }), /read only/);
});

test('Mood Garden replaces one slot in place and keeps its note', t => {
  const { run } = setup(t);
  const id = draftOf(run, moodGarden);
  run('add_to_home', { id, recipe: moodGarden });
  const add = values => run('add_entry', { id, collection: 'moods', values });
  const morning = { day: '2026-12-31', weekday: 'Thursday', slot: 'Morning', mood: 'calm' };
  add({ ...morning, note: 'A quiet walk' });
  const [first] = run('entries', { id });
  add({ ...morning, slot: 'Evening', mood: 'happy', note: 'Dinner with friends' });
  assert.throws(() => add({ ...morning, mood: 'unknown' }));
  assert.deepEqual(run('entries', { id }).find(entry => entry.id === first.id), first);
  add({ ...morning, mood: 'focused' });
  const entries = run('entries', { id });
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.find(entry => entry.id === first.id), {
    ...first, values: { ...morning, mood: 'focused', note: 'A quiet walk' },
  });
  assert.equal(entries.find(entry => entry.values.slot === 'Evening').values.note, 'Dinner with friends');
});

test('two queued Mood Garden saves leave one entry for the slot', async t => {
  const { run } = setup(t);
  const id = draftOf(run, moodGarden);
  run('add_to_home', { id, recipe: moodGarden });
  const save = values => Promise.resolve().then(() => run('add_entry', {
    id, collection: 'moods', values: { day: '2026-12-31', weekday: 'Thursday', slot: 'Morning', ...values },
  }));
  await Promise.all([save({ mood: 'calm', note: 'First note' }), save({ mood: 'happy', note: 'Latest note' })]);
  const entries = run('entries', { id });
  assert.deepEqual(entries.map(({ values }) => [values.mood, values.note]), [['happy', 'Latest note']]);
});
