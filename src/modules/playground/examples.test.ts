import test from 'node:test';
import assert from 'node:assert/strict';
import { examples } from './examples.ts';
import { checkRecipe, entryProblem, fillSources, weekdays, type Field, type Part, type Scalar } from './recipe.ts';
import { bodyMarks, compare, localDay, runActions, select, sorted, startState, textOf, valueOf, type Context } from './values.ts';

test('every self-contained Playground example passes checkRecipe', () => {
  assert.equal(examples.length, 16);
  for (const example of examples.filter(item => !item.data.some(data => 'source' in data))) {
    const checked = checkRecipe(example);
    assert.equal(checked.ok, true, `${example.title}: ${checked.ok ? '' : checked.problems.join('; ')}`);
  }
});

function leaves(part: Part): Part[] {
  return 'parts' in part ? part.parts.flatMap(leaves) : [part];
}

function exampleContext(example: typeof examples[number], now = new Date(2027, 0, 4, 12)): Context {
  return { recipe: fillSources(example, []), state: startState(example), entries: [], now };
}

function fieldInput(field: Field, now: Date): Scalar {
  switch (field.type) {
    case 'text': return 'Example';
    case 'choice': return field.choices![0];
    case 'number': return 3;
    case 'date': return localDay(now);
    case 'yesno': return false;
  }
}

test('the four new examples can fill every required field from an empty Home widget', () => {
  const ready = examples.slice(0, 4);
  assert.deepEqual(ready.map(example => example.title), ["Today's training", 'Calories', 'Water', 'Upcoming']);

  for (const example of ready) {
    const context = exampleContext(example);
    const parts = leaves(example.view);
    for (const collection of context.recipe.data) {
      assert.equal(collection.keep_samples, undefined);
      const forms = parts.filter((part): part is Extract<Part, { part: 'form' }> =>
        part.part === 'form' && part.to === collection.id);
      const buttons = parts.filter((part): part is Extract<Part, { part: 'button' }> => part.part === 'button' &&
        part.press.some(action => action.do === 'add_entry' && action.to === collection.id));
      assert.ok(forms.length + buttons.length > 0, collection.id);

      // Exercise all weekdays, including automatic values and blank optional inputs.
      for (const [index, weekday] of weekdays.entries()) {
        const now = new Date(2027, 0, 4 + index, 12);
        const current = { ...context, now };
        for (const form of forms) {
          for (const leaveOptionalBlank of [false, true]) {
            const payload: Record<string, Scalar> = {};
            for (const id of form.fields) {
              const field = collection.fields.find(field => field.id === id);
              assert.ok(field, id);
              payload[id] = leaveOptionalBlank && !field.required ? null : fieldInput(field, now);
            }
            for (const [id, value] of Object.entries(form.also ?? {})) {
              const resolved = valueOf(current, value);
              payload[id] = id === 'day' && resolved === 'today' ? localDay(now) : resolved;
            }
            assert.equal(entryProblem(collection, payload), undefined, form.button);
            assert.equal(payload.day, localDay(now));
            if (collection.id === 'meals') assert.equal(payload.weekday, weekday);
            if (collection.id === 'moves') assert.equal(payload.done, false);
          }
        }
        for (const button of buttons) {
          const added = runActions(current, button.press).add;
          assert.ok(added.length > 0, button.name);
          for (const entry of added) {
            assert.equal(entry.collection, collection.id);
            assert.equal(entryProblem(collection, entry.values), undefined, button.name);
            assert.equal(entry.values.day, localDay(now));
          }
        }
      }
    }
  }
});

test('training marks a muscle as planned until all of its exercises today are done', () => {
  const context = exampleContext(examples[0]);
  const map = leaves(context.recipe.view).find(part => part.part === 'body');
  assert.ok(map);
  const created_at = context.now.toISOString();
  const entries = [
    { id: '1', collection: 'moves', created_at, values: { day: 'today', muscle: 'Chest', done: true } },
    { id: '2', collection: 'moves', created_at, values: { day: 'today', muscle: 'Chest', done: false } },
    { id: '3', collection: 'moves', created_at, values: { day: '2027-01-03', muscle: 'Chest', done: false } },
  ];
  assert.equal(bodyMarks({ ...context, entries }, map.marks).get('Chest'), 'accent');
  assert.equal(bodyMarks({ ...context, entries: [entries[0], entries[2]] }, map.marks).get('Chest'), '#22d3ee');
});

test('Upcoming shows today first and sorts later events without showing past events', () => {
  const context = exampleContext(examples[3]);
  const entries = ['2027-01-06', '2027-01-03', '2027-01-05', '2027-01-04'].map(day => ({
    id: day, collection: 'events', values: { day }, created_at: context.now.toISOString(),
  }));
  const current = { ...context, entries };
  const visible = leaves(current.recipe.view).flatMap(part => {
    if (part.part !== 'list') return [];
    assert.ok(part.sort);
    return sorted(current, part.of, select(current, part.of, part.where), part.sort);
  });
  assert.deepEqual(visible.map(entry => entry.id), ['2027-01-04', '2027-01-05', '2027-01-06']);
});

test('Mood Garden prompts for the next missing slot today', () => {
  const garden = examples.find(example => example.title === 'Mood Garden');
  assert.ok(garden);
  const context = exampleContext(garden);
  const parts = leaves(garden.view);
  const choice = parts.findIndex(part => part.part === 'choice' && part.name === 'Time of day');
  assert.ok(choice >= 3);
  const prompts = parts.slice(choice - 3, choice);
  const entry = (slot: string, day: string) => ({
    id: day + slot, collection: 'moods', values: { slot, day }, created_at: context.now.toISOString(),
  });
  const morning = entry('Morning', localDay(context.now));
  const evening = entry('Evening', localDay(context.now));
  const cases = [
    { entries: [], expected: 'How was your morning?' },
    { entries: [morning], expected: 'How was your evening?' },
    { entries: [evening], expected: 'How was your morning?' },
    { entries: [morning, evening], expected: 'Morning and evening are saved for today.' },
  ];
  for (const { entries, expected } of cases) {
    const current = { ...context, entries: [...entries, entry('Morning', '2027-01-03'), entry('Evening', '2027-01-03')] };
    const visible = prompts.flatMap(part => {
      assert.ok(part.part === 'text' && part.when);
      return part.when.every(rule => compare(valueOf(current, rule.if), rule.is, valueOf(current, rule.than)))
        ? [textOf(current, part.text)] : [];
    });
    assert.deepEqual(visible, [expected]);
  }
});
