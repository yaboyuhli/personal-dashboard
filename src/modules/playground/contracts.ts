import { z } from 'zod';
import type { Operation } from '../../shared/modules.ts';
import { recipeSchema } from './recipe.ts';

const id = z.uuid();
const name = z.string().min(1).max(32);
const scalar = z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]);
const values = z.record(name, scalar).refine(item => Object.keys(item).length <= 12, 'At most 12 fields');
const entry = z.strictObject({ id, collection: name, values: z.record(z.string(), scalar), created_at: z.iso.datetime() });
const savedState = z.record(name, scalar).refine(item => Object.keys(item).length <= 20, 'At most 20 states');

// "windowOnly" operations are never offered to an assistant: only the user adds a widget to Home,
// puts an older draft back or deletes something for good.
export default [{
  name: 'playground.format',
  input: z.null(),
  output: z.strictObject({ guide: z.string(), format: z.record(z.string(), z.unknown()), example: recipeSchema }),
  permission: 'playground.build',
  risk: 'read',
}, {
  name: 'playground.list',
  input: z.null(),
  output: z.array(z.strictObject({
    id, title: z.string(), icon: z.string(), added: z.boolean(), changed: z.boolean(), updated_at: z.iso.datetime(),
  })),
  permission: 'playground.build',
  risk: 'read',
}, {
  name: 'playground.read',
  input: z.strictObject({ id }),
  output: z.strictObject({ id, recipe: recipeSchema }),
  permission: 'playground.build',
  risk: 'read',
}, {
  name: 'playground.draft',
  input: z.strictObject({ id: id.nullable(), recipe: z.record(z.string(), z.unknown()) }),
  output: z.discriminatedUnion('saved', [
    z.strictObject({ saved: z.literal(true), id }),
    z.strictObject({ saved: z.literal(false), problems: z.array(z.string()) }),
  ]),
  permission: 'playground.build',
  risk: 'draft',
}, {
  name: 'playground.entries',
  input: z.strictObject({ id }),
  output: z.array(entry),
  permission: 'playground.read',
  risk: 'read',
}, {
  name: 'playground.add_entry',
  input: z.strictObject({ id, collection: name, values }),
  output: z.null(),
  permission: 'playground.write',
  risk: 'write',
}, {
  name: 'playground.edit_entry',
  input: z.strictObject({ id, entry: id, values }),
  output: z.null(),
  permission: 'playground.write',
  risk: 'write',
}, {
  name: 'playground.remove_entry',
  input: z.strictObject({ id, entry: id }),
  output: z.null(),
  permission: 'playground.write',
  risk: 'write',
}, {
  name: 'playground.home',
  input: z.null(),
  output: z.array(z.strictObject({ id, recipe: recipeSchema, state: savedState })),
  permission: 'playground.read',
  risk: 'read',
  windowOnly: true,
}, {
  name: 'playground.keep_state',
  input: z.strictObject({ id, state: savedState }),
  output: z.null(),
  permission: 'playground.write',
  risk: 'write',
  windowOnly: true,
}, {
  name: 'playground.add_to_home',
  input: z.strictObject({ id, recipe: recipeSchema }),
  output: z.null(),
  permission: 'playground.write',
  risk: 'write',
  windowOnly: true,
}, {
  name: 'playground.undo',
  input: z.strictObject({ id }),
  output: z.boolean(),
  permission: 'playground.write',
  risk: 'write',
  windowOnly: true,
}, {
  name: 'playground.delete_forever',
  input: z.strictObject({ id }),
  output: z.null(),
  permission: 'playground.write',
  risk: 'write',
  windowOnly: true,
}] as const satisfies readonly Operation[];

export type WidgetEntry = z.infer<typeof entry>;
export type WidgetSummary = { id: string; title: string; icon: string; added: boolean; changed: boolean; updated_at: string };
export type HomeRecipe = { id: string; recipe: z.infer<typeof recipeSchema>; state: z.infer<typeof savedState> };
