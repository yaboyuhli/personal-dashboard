import test from 'node:test';
import assert from 'node:assert/strict';
import { examples } from './examples.ts';
import { checkRecipe } from './recipe.ts';

test('every Playground example passes checkRecipe', () => {
  assert.equal(examples.length, 10);
  for (const example of examples) {
    const checked = checkRecipe(example);
    assert.equal(checked.ok, true, `${example.title}: ${checked.ok ? '' : checked.problems.join('; ')}`);
  }
});
