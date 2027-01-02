import test from 'node:test';
import assert from 'node:assert/strict';
import { examples } from './examples.ts';
import { checkRecipe } from './recipe.ts';

test('every self-contained Playground example passes checkRecipe', () => {
  assert.equal(examples.length, 12);
  for (const example of examples.filter(item => !item.data.some(data => 'source' in data))) {
    const checked = checkRecipe(example);
    assert.equal(checked.ok, true, `${example.title}: ${checked.ok ? '' : checked.problems.join('; ')}`);
  }
});
