import type { SourceInfo } from '../../shared/sources.ts';
import { z } from 'zod';
import { iconNames } from '../../shared/icons.ts';
import { muscleChoices, musclesNamed } from './body.ts';

// A widget is data, never code: everything it can show or do is named here and checked.
export const recipeSizeLimit = 64 * 1024;
export const entryLimit = 5_000;
export const entrySizeLimit = 8 * 1024;
const nodeLimit = 200;
const depthLimit = 8;

const id = z.string().regex(/^(?!constructor$)[a-z][a-z0-9_]{0,31}$/);
const label = z.string().trim().min(1).max(80);
const words = z.string().max(500);
const scalar = z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]);
export type Scalar = z.infer<typeof scalar>;

const field = z.strictObject({
  id,
  name: label,
  type: z.enum(['text', 'number', 'yesno', 'date', 'choice']),
  choices: z.array(label).min(1).max(30).optional(),
  unit: z.string().max(12).optional(),
  max_length: z.number().int().min(1).max(2_000).optional(),
  required: z.boolean().optional(),
}).refine(({ type, max_length }) => max_length === undefined || type === 'text', 'Only text fields have max_length')
  .refine(({ type, choices }) => (type === 'choice') === (choices !== undefined), 'Only a choice field has choices, and it needs them');
export type Field = z.infer<typeof field>;

const periods = ['today', 'through_today', 'this_week', 'last_week', 'this_month'] as const;
const isPeriod = (is: string) => periods.some(period => period === is);
export const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const weekdayValue = z.strictObject({ today: z.literal('weekday'), plus: z.number().int().min(-6).max(6).optional() });
const condition = z.strictObject({
  field: id,
  is: z.enum(['equal', 'not_equal', 'more', 'less', 'contains', 'last_days', ...periods]),
  value: z.union([scalar, z.strictObject({ state: id }), weekdayValue]).optional(),
}).refine(({ is, value }) => isPeriod(is) === (value === undefined), 'Calendar periods take no value, the others need one')
  .refine(({ is, value }) => is !== 'last_days' || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 366)
    || (value !== null && typeof value === 'object' && 'state' in value), 'last_days needs a whole number of days from 1 to 366');
export type Condition = z.infer<typeof condition>;
const where = z.array(condition).max(6).optional();

// A value is a fixed one, one kept in the widget's state, or one worked out from its entries.
const value = z.union([
  scalar,
  z.strictObject({ state: id }),
  z.strictObject({ count: id, where }),
  weekdayValue,
  z.strictObject({ days_since: id, field: id, where }),
  z.strictObject({ calculate: z.enum(['sum', 'average', 'lowest', 'highest', 'latest', 'mode']), of: id, field: id, where }),
]);
export type Value = z.infer<typeof value>;
const textValues = z.array(value).min(1).max(12);
const text = z.union([words, textValues]);
export type Text = z.infer<typeof text>;

const themeColors = ['accent', 'on_accent', 'glow', 'text', 'muted', 'card', 'subtle', 'shade', 'danger', 'none'] as const;
const plainColor = z.union([z.enum(themeColors), z.string().regex(/^#[0-9a-f]{6}$/i)]);
export type PlainColor = z.infer<typeof plainColor>;
const comparison = z.strictObject({ if: value, is: z.enum(['equal', 'not_equal', 'more', 'less']), than: value });
// The first rule that fits wins, otherwise "otherwise" is used.
const color = z.union([plainColor, z.strictObject({
  rules: z.array(comparison.extend({ color: plainColor })).min(1).max(8),
  otherwise: plainColor,
})]);
export type Color = z.infer<typeof color>;

const action = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('set'), state: id, to: value }),
  z.strictObject({ do: z.literal('add_to'), state: id, amount: z.number() }),
  z.strictObject({ do: z.literal('toggle'), state: id }),
  z.strictObject({ do: z.literal('add_entry'), to: id, values: z.record(id, value) }),
  z.strictObject({ do: z.literal('pick_random'), from: id, field: id, state: id, where }),
  z.strictObject({ do: z.literal('celebrate') }),
]);
export type Action = z.infer<typeof action>;
const actions = z.array(action).min(1).max(20);

const coordinate = z.number().min(-2_000).max(2_000);
// Only drawing commands with numbers, starting with a move to a point.
const path = z.string().max(4_000).regex(/^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9+\-.,\s]*$/)
  .refine(text => (text.match(/\d+(?:\.\d*)?|\.\d+/g) ?? []).filter(number => Number(number) <= 10_000).length >= 4 &&
    !/\d{6}/.test(text.replace(/\.\d+/g, '')), 'A path needs at least two points with normal coordinates');
const length = z.number().min(0).max(2_000);
const look = {
  id: id.optional(),
  fill: color.optional(),
  stroke: color.optional(),
  width: z.number().min(0).max(40).optional(),
  opacity: z.number().min(0).max(1).optional(),
  name: z.union([label, textValues]).optional(), // read aloud, and needed when the shape can be clicked
  press: actions.optional(),
  motion: z.enum(['breathe', 'turn', 'sway', 'float', 'flicker']).optional(),
};
const shape = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('path'), d: path, ...look }),
  z.strictObject({ shape: z.literal('circle'), x: coordinate, y: coordinate, r: length, ...look }),
  z.strictObject({ shape: z.literal('ellipse'), x: coordinate, y: coordinate, rx: length, ry: length, ...look }),
  z.strictObject({ shape: z.literal('box'), x: coordinate, y: coordinate, w: length, h: length, round: length.optional(), ...look }),
  z.strictObject({ shape: z.literal('line'), x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate, ...look }),
  z.strictObject({ shape: z.literal('words'), x: coordinate, y: coordinate, text, size: z.number().min(2).max(200), anchor: z.enum(['start', 'middle', 'end']).optional(), ...look }),
]).refine(({ press, name }) => !press || typeof name === 'string', 'A shape that can be pressed needs a name');
export type Shape = z.infer<typeof shape>;

const gap = z.enum(['none', 'small', 'normal', 'large']).optional();
const align = z.enum(['start', 'center', 'end', 'spread']).optional();
const leaf = [
  z.strictObject({ part: z.literal('text'), text, when: z.array(comparison).min(1).max(4).optional(), style: z.enum(['title', 'body', 'small', 'big_number']).optional(), color: color.optional() }),
  z.strictObject({ part: z.literal('icon'), icon: z.enum(iconNames), color: color.optional() }),
  z.strictObject({ part: z.literal('number'), name: label, value, unit: z.string().max(12).optional(), color: color.optional() }),
  z.strictObject({ part: z.literal('progress'), name: label, value, goal: value, goal_is_remaining: z.boolean().optional(), featured: z.boolean().optional(), clear: label.optional(), style: z.enum(['bar', 'ring']), unit: z.string().max(12).optional(), color: color.optional() }),
  z.strictObject({ part: z.literal('button'), name: label, icon: z.enum(iconNames).optional(), strong: z.boolean().optional(), press: actions }),
  z.strictObject({ part: z.literal('input'), name: label, state: id }),
  z.strictObject({
    part: z.literal('slider'), name: label, state: id, min: z.number(), max: z.number(),
    step: z.number().positive().optional(), unit: z.string().max(12).optional(), style: z.enum(['line', 'dial']), color: color.optional(),
  }),
  z.strictObject({ part: z.literal('choice'), name: label, state: id, options: z.array(label).min(2).max(6) }),
  z.strictObject({ part: z.literal('clock'), name: label, style: z.enum(['digital', 'rings']), seconds: z.boolean().optional() }),
  z.strictObject({
    part: z.literal('board'), name: label, of: id, column: id, title: id,
    details: z.array(id).max(2).optional(), where, can_remove: z.boolean().optional(),
  }),
  z.strictObject({ part: z.literal('form'), to: id, fields: z.array(id).min(1).max(12), also: z.record(id, value).optional(), button: label }),
  z.strictObject({
    part: z.literal('list'), style: z.enum(['cards', 'tiles', 'timed']).optional(), of: id, title: id, details: z.array(id).max(4).optional(), check: id.optional(), days_left: id.optional(),
    where, newest_first: z.boolean().optional(), sort: z.strictObject({ by: id, order: z.enum(['up', 'down']) }).optional(), limit: z.number().int().min(1).max(50).optional(), empty: words.optional(), can_remove: z.boolean().optional(),
  }),
  z.strictObject({
    part: z.literal('week'), name: label, of: id, weekday: id, title: id,
    details: z.array(id).max(2).optional(), where, can_remove: z.boolean().optional(),
  }),
  z.strictObject({
    part: z.literal('chart'), name: label, of: id, along: id, field: id, style: z.enum(['line', 'bars']),
    where, limit: z.number().int().min(2).max(100).optional(), color: color.optional(),
  }),
  z.strictObject({
    part: z.literal('shares'), name: label, of: id, by: id, field: id.optional(), where,
    unit: z.string().max(12).optional(), colors: z.array(plainColor).min(1).max(8).optional(),
  }),
  z.strictObject({
    part: z.literal('groups'), name: label, of: id, by: id, calculate: z.enum(['average', 'sum', 'count']), field: id.optional(), where,
    unit: z.string().max(12).optional(), color: plainColor.optional(),
  }),
  z.strictObject({
    part: z.literal('days'), name: label, of: id, day: id, field: id.optional(), where,
    weeks: z.number().int().min(1).max(26),
    choices: z.strictObject({ field: id, colors: z.record(label, plainColor) }).optional(), unit: z.string().max(12).optional(), color: plainColor.optional(),
  }),
  z.strictObject({ part: z.literal('timer'), name: label, seconds: z.number().int().min(1).max(86_400), done: actions.optional() }),
  z.strictObject({
    part: z.literal('drawing'), name: label, width: z.number().min(1).max(2_000), height: z.number().min(1).max(2_000),
    shapes: z.array(shape).min(1).max(150),
  }),
  z.strictObject({
    part: z.literal('body'), name: label,
    marks: z.array(z.strictObject({ of: id, muscle: id, where, color: plainColor })).min(1).max(4),
    pick: id.optional(),
  }),
] as const;
type Leaf = z.infer<typeof leaf[number]>;
export type Part = Leaf | {
  part: 'row' | 'column'; parts: Part[]; gap?: z.infer<typeof gap>; align?: z.infer<typeof align>; show_if?: z.infer<typeof shown>;
};
const shown = z.strictObject({ state: id, is: z.enum(['equal', 'not_equal', 'more', 'less']), than: scalar }).optional();
const part: z.ZodType<Part> = z.lazy(() => z.discriminatedUnion('part', [
  ...leaf,
  z.strictObject({ part: z.literal('row'), parts: z.array(part).min(1).max(30), gap, align, show_if: shown }),
  z.strictObject({ part: z.literal('column'), parts: z.array(part).min(1).max(30), gap, align, show_if: shown }),
]));

const fields = z.array(field).min(1).max(12);
const collection = z.strictObject({
  id, name: label, fields, replace_by: z.array(id).min(1).max(4).optional(), samples: z.array(z.record(id, scalar)).max(20).optional(), keep_samples: z.boolean().optional(),
});
export type Collection = z.infer<typeof collection>;

export function sameEntryKey(collection: Collection, first: Record<string, Scalar>, second: Record<string, Scalar>) {
  return collection.replace_by?.every(key => first[key] === second[key]) ?? false;
}
const state = z.strictObject({ id, name: label, type: z.enum(['text', 'number', 'yesno']), start: scalar, keep: z.boolean().optional() });
export type State = z.infer<typeof state>;

export const recipeSchema = z.strictObject({
  version: z.literal(1),
  title: z.string().trim().min(1).max(40),
  icon: z.enum(iconNames),
  frame: z.literal('none').optional(),
  size: z.strictObject({ w: z.number().int().min(2).max(12), h: z.number().int().min(2).max(40) }),
  data: z.array(z.union([collection, z.strictObject({ id, source: id })])).max(6),
  state: z.array(state).max(20),
  view: part,
});
export type DisplayRecipe = Omit<Recipe, 'data'> & { data: Collection[] };

export function fillSources(recipe: Recipe, sources: readonly SourceInfo[]): DisplayRecipe {
  return { ...recipe, data: recipe.data.map(item => {
    if (!('source' in item)) return item;
    const info = sources.find(source => source.id === item.source);
    return { id: item.id, name: info?.name ?? item.source, fields: [...(info?.fields ?? [])] };
  }) };
}
export type Recipe = z.infer<typeof recipeSchema>;

const savedDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

// "today" stands for the current day in samples and actions; saved entries hold the real day.
export function matchesType({ type, choices, max_length }: Pick<Field, 'type' | 'choices' | 'max_length'>, item: Scalar) {
  if (item === null) return true;
  switch (type) {
    case 'number': return typeof item === 'number' && Number.isFinite(item);
    case 'yesno': return typeof item === 'boolean';
    case 'date': return item === 'today' || savedDate.safeParse(item).success;
    case 'choice': return typeof item === 'string' && choices!.includes(item);
    case 'text': return typeof item === 'string' && (max_length === undefined || item.length <= max_length);
  }
}

// Each returns the problem in words, or nothing.
export function entryProblem(collection: Collection, values: Record<string, Scalar>) {
  return valuesProblem(collection, values) ?? missingField(collection, values);
}

export function valuesProblem({ fields, name }: Collection, values: Record<string, Scalar>) {
  for (const key of Object.keys(values)) {
    const known = fields.find(({ id }) => id === key);
    if (!known) return `"${name}" has no field "${key}"`;
    if (!matchesType(known, values[key])) return `"${key}" in "${name}" must be a ${known.type}`;
  }
}

export function missingField({ fields, name }: Pick<Collection, 'fields' | 'name'>, values: Record<string, Scalar>) {
  const missing = fields.find(({ id, required }) => required && (values[id] === undefined || values[id] === null || values[id] === ''));
  return missing && `"${missing.id}" in "${name}" is required`;
}

// Everything a recipe names must exist, so that a widget never fails while it is used.
function problems(recipe: { data: Collection[]; state: State[]; view: Part }): string[] {
  const found: string[] = [];
  const collections = new Map(recipe.data.map(item => [item.id, item]));
  const states = new Map(recipe.state.map(item => [item.id, item]));
  if (collections.size < recipe.data.length) found.push('Two kinds of data have the same id');
  if (states.size < recipe.state.length) found.push('Two states have the same id');
  for (const item of recipe.data) {
    if (new Set(item.fields.map(({ id }) => id)).size < item.fields.length) found.push(`Two fields of "${item.id}" have the same id`);
    if (item.keep_samples && !item.samples?.length) found.push(`"${item.id}" needs samples to use keep_samples`);
    for (const key of item.replace_by ?? []) {
      if (!item.fields.some(field => field.id === key && field.required)) found.push(`Replacement field "${key}" in "${item.id}" must exist and be required`);
    }
    if (item.replace_by && new Set(item.replace_by).size !== item.replace_by.length) found.push('Replacement fields must be distinct');
    const sampleKeys = new Set<string>();
    for (const sample of item.samples ?? []) {
      if (item.replace_by) {
        const key = JSON.stringify(item.replace_by.map(field => sample[field]));
        if (sampleKeys.has(key)) found.push(`Samples in "${item.id}" share a replacement key`);
        sampleKeys.add(key);
      }
      const problem = entryProblem(item, sample);
      if (problem) found.push(`Sample: ${problem}`);
      if (item.keep_samples && item.fields.some(({ id, type }) => type === 'date' && sample[id] === 'today')) {
        found.push(`Samples in "${item.id}" need a real date instead of "today" with keep_samples`);
      }
      if (item.keep_samples && JSON.stringify(sample).length > entrySizeLimit) {
        found.push(`A kept sample in "${item.id}" is too large: its saved JSON can have at most ${entrySizeLimit} characters`);
      }
    }
  }
  for (const item of recipe.state) {
    if (item.start === null || !matchesType(item, item.start)) found.push(`State "${item.id}" must start with a ${item.type}`);
  }

  function needState(name: string, type?: State['type']) {
    const item = states.get(name);
    if (!item) found.push(`There is no state "${name}"`);
    else if (type && item.type !== type) found.push(`State "${name}" must be a ${type}`);
  }
  function needField(from: string, name: string, type?: Field['type']) {
    const item = collections.get(from);
    if (!item) return void found.push(`There is no data "${from}"`);
    const known = item.fields.find(({ id }) => id === name);
    if (!known) found.push(`"${from}" has no field "${name}"`);
    else if (type && known.type !== type) found.push(`"${name}" in "${from}" must be a ${type}`);
    return known;
  }
  function checkWhere(from: string, list?: Condition[]) {
    for (const { field, is, value } of list ?? []) {
      const known = needField(from, field, isPeriod(is) || is === 'last_days' ? 'date' : undefined);
      if (value && typeof value === 'object') {
        if ('state' in value) needState(value.state);
        else if (known?.type === 'choice' && !weekdays.every(day => known.choices?.includes(day))) {
          found.push(`"${field}" in "${from}" must include all seven English weekday names to compare with today’s weekday`);
        }
      }
    }
  }
  function checkValue(item: Value) {
    if (item === null || typeof item !== 'object') return;
    if ('state' in item) return needState(item.state);
    if ('today' in item) return;
    if ('days_since' in item) {
      needField(item.days_since, item.field, 'date');
      return checkWhere(item.days_since, item.where);
    }
    if ('count' in item) {
      if (!collections.has(item.count)) found.push(`There is no data "${item.count}"`);
      return checkWhere(item.count, item.where);
    }
    needField(item.of, item.field, item.calculate === 'latest' ? undefined : item.calculate === 'mode' ? 'choice' : 'number');
    checkWhere(item.of, item.where);
  }
  function checkText(item: Text) {
    if (typeof item !== 'string') item.forEach(checkValue);
  }
  function checkColor(item?: Color) {
    if (item && typeof item === 'object') for (const rule of item.rules) { checkValue(rule.if); checkValue(rule.than); }
  }
  function checkEntryValue(to: string, name: string, entry: Value) {
    needField(to, name);
    checkValue(entry);
    const known = collections.get(to)?.fields.find(field => field.id === name);
    if (known && (entry === null || typeof entry !== 'object') && !matchesType(known, entry)) {
      found.push(`"${name}" in "${to}" must be a ${known.type}`);
    }
  }
  function checkActions(list?: Action[]) {
    for (const item of list ?? []) {
      switch (item.do) {
        case 'set': needState(item.state); checkValue(item.to); break;
        case 'add_to': needState(item.state, 'number'); break;
        case 'toggle': needState(item.state, 'yesno'); break;
        case 'pick_random': {
          needState(item.state, 'text');
          const field = needField(item.from, item.field);
          if (field && field.type !== 'text' && field.type !== 'choice') found.push('pick_random needs a text or choice field');
          checkWhere(item.from, item.where);
          break;
        }
        case 'add_entry':
          if (!collections.has(item.to)) found.push(`There is no data "${item.to}"`);
          for (const [name, entry] of Object.entries(item.values)) checkEntryValue(item.to, name, entry);
          for (const { id, required } of collections.get(item.to)?.fields ?? []) {
            if (required && !Object.hasOwn(item.values, id)) found.push(`Adding to "${item.to}" needs the required field "${id}"`);
          }
      }
    }
  }

  let count = 0;
  function visit(item: Part, depth: number) {
    count++;
    if (depth > depthLimit) return void found.push(`Parts are nested deeper than ${depthLimit} levels`);
    if ('color' in item) checkColor(item.color);
    switch (item.part) {
      case 'row':
      case 'column':
        if (item.show_if) needState(item.show_if.state);
        item.parts.forEach(child => visit(child, depth + 1));
        break;
      case 'text':
        checkText(item.text);
        for (const rule of item.when ?? []) { checkValue(rule.if); checkValue(rule.than); }
        break;
      case 'number': checkValue(item.value); break;
      case 'progress': checkValue(item.value); checkValue(item.goal); break;
      case 'button': checkActions(item.press); break;
      case 'input': needState(item.state); break;
      case 'slider': {
        needState(item.state, 'number');
        const steps = (item.max - item.min) / (item.step ?? 1);
        const whole = Math.round(steps);
        if (!(whole >= 1 && whole <= 1000 && Math.abs(steps - whole) < 1e-9)) {
          found.push(`"${item.name}" needs min below max and 1 to 1000 whole steps`);
        }
        const start = states.get(item.state)?.start;
        if (typeof start === 'number' && (start < item.min || start > item.max)) {
          found.push(`"${item.name}" must start inside its range`);
        }
        break;
      }
      case 'choice': {
        needState(item.state, 'text');
        const start = states.get(item.state)?.start;
        if (new Set(item.options).size !== item.options.length) found.push(`"${item.name}" needs distinct options`);
        if (typeof start === 'string' && start !== '' && !item.options.includes(start)) {
          found.push(`"${item.name}" must start empty or with one of its options`);
        }
        break;
      }
      case 'form': {
        item.fields.forEach(name => needField(item.to, name));
        for (const [name, entry] of Object.entries(item.also ?? {})) {
          checkEntryValue(item.to, name, entry);
          if (item.fields.includes(name)) found.push(`The form for "${item.to}" asks for "${name}", so "also" cannot set it`);
        }
        const missing = collections.get(item.to)?.fields
          .find(({ id, required }) => required && !item.fields.includes(id) && !Object.hasOwn(item.also ?? {}, id));
        if (missing) found.push(`The form for "${item.to}" needs the required field "${missing.id}"`);
        break;
      }
      case 'week':
      case 'board':
      case 'list': {
        needField(item.of, item.title);
        item.details?.forEach(name => needField(item.of, name));
        if (item.part === 'week') {
          const weekday = needField(item.of, item.weekday);
          if (weekday && (weekday.type !== 'choice' || weekday.choices?.length !== weekdays.length || !weekdays.every(day => weekday.choices?.includes(day)))) {
            found.push(`"${item.weekday}" in "${item.of}" must be a choice field with exactly the seven English weekday names`);
          }
          if (weekday && !weekday.required) found.push(`"${item.weekday}" in "${item.of}" must be required for a week part`);
        } else if (item.part === 'board') {
          const column = needField(item.of, item.column, 'choice');
          const choices = column?.choices ?? [];
          if (column && (choices.length < 2 || choices.length > 5 || new Set(choices).size !== choices.length)) {
            found.push(`"${item.column}" in "${item.of}" needs 2 to 5 distinct choices for a board`);
          }
        } else {
          if (item.check) needField(item.of, item.check, 'yesno');
          if (item.days_left) needField(item.of, item.days_left, 'date');
          if (item.sort) needField(item.of, item.sort.by);
        }
        checkWhere(item.of, item.where);
        break;
      }
      case 'chart':
        needField(item.of, item.along);
        needField(item.of, item.field, 'number');
        checkWhere(item.of, item.where);
        break;
      case 'shares':
        needField(item.of, item.by);
        if (item.field) needField(item.of, item.field, 'number');
        checkWhere(item.of, item.where);
        break;
      case 'groups':
        needField(item.of, item.by);
        if (item.field) needField(item.of, item.field, 'number');
        if ((item.calculate === 'count') !== (item.field === undefined)) found.push(`"${item.name}": average and sum need a number field, count takes none`);
        checkWhere(item.of, item.where);
        break;
      case 'days':
        needField(item.of, item.day, 'date');
        if (item.choices) {
          const options = needField(item.of, item.choices.field, 'choice')?.choices ?? [];
          const colors = Object.keys(item.choices.colors);
          if (colors.length !== options.length || options.some(option => !colors.includes(option))) {
            found.push(`"${item.name}" needs one colour for each choice`);
          }
          if (item.field || item.unit || item.color) found.push('Choice days use choice colours alone');
        }
        if (item.field) needField(item.of, item.field, 'number');
        checkWhere(item.of, item.where);
        break;
      case 'timer': checkActions(item.done); break;
      case 'body':
        if (item.pick) needState(item.pick, 'text');
        for (const mark of item.marks) {
          const muscle = needField(mark.of, mark.muscle);
          if (muscle && muscle.type !== 'text' && muscle.type !== 'choice') {
            found.push(`"${mark.muscle}" in "${mark.of}" must be a text or choice field for a body part`);
          }
          if (muscle?.type === 'choice' && !muscle.choices?.some(choice => musclesNamed(choice).length)) {
            found.push(`"${mark.muscle}" in "${mark.of}" needs at least one of these choices: ${muscleChoices.join(', ')}`);
          }
          checkWhere(mark.of, mark.where);
        }
        break;
      case 'drawing':
        for (const entry of item.shapes) {
          checkColor(entry.fill);
          checkColor(entry.stroke);
          checkActions(entry.press);
          if (entry.name) checkText(entry.name);
          if (entry.shape === 'words') checkText(entry.text);
        }
    }
  }
  visit(recipe.view, 1);
  if (count > nodeLimit) found.push(`A widget can have at most ${nodeLimit} parts`);
  return [...new Set(found)].slice(0, 20);
}

// Checked first, because writing and parsing follow the nesting and could run out of stack.
function tooDeep(input: unknown) {
  let level: unknown[] = [input];
  for (let depth = 0; level.length; depth++) {
    if (depth > 60 || level.length > recipeSizeLimit) return true;
    level = level.flatMap(item => item && typeof item === 'object' ? Object.values(item) : []);
  }
  return false;
}

export type Checked = { ok: true; recipe: Recipe } | { ok: false; problems: string[] };

// Says in words what is wrong, so the assistant can correct itself.
export function checkRecipe(input: unknown, sources: readonly SourceInfo[] = []): Checked {
  if (tooDeep(input)) return { ok: false, problems: [`Parts are nested deeper than ${depthLimit} levels, or there are too many`] };
  let size: number;
  try {
    size = JSON.stringify(input)?.length ?? 0;
  } catch {
    return { ok: false, problems: ['The recipe is not plain data'] };
  }
  if (size > recipeSizeLimit) return { ok: false, problems: [`The recipe is larger than ${recipeSizeLimit / 1024} KB`] };
  const parsed = recipeSchema.safeParse(input);
  if (parsed.success) {
    const recipe = parsed.data;
    const linked = recipe.data.filter(item => 'source' in item);
    const issues = linked.flatMap(item => sources.some(source => source.id === item.source) ? [] :
      [`Unknown source "${item.source}"`]);
    const names = new Set(linked.map(item => item.id));
    // Source-derived values may be rendered, but cannot flow into state or any entry write.
    const reads = (value: unknown): boolean => {
      if (!value || typeof value !== 'object') return false;
      return Object.entries(value).some(([key, child]) =>
        (['count', 'days_since', 'of'].includes(key) && typeof child === 'string' && names.has(child)) || reads(child));
    };
    const visit = (value: unknown): void => {
      if (!value || typeof value !== 'object') return;
      const node = value as Record<string, unknown>;
      const linkedId = (key: string) => typeof node[key] === 'string' && names.has(node[key]);
      if ((node.do === 'add_entry' || node.part === 'form') && linkedId('to') ||
          node.do === 'pick_random' && linkedId('from') ||
          (node.part === 'board' || node.can_remove === true || node.part === 'list' && node.check) && linkedId('of') ||
          node.pick && Array.isArray(node.marks) && node.marks.some(mark => names.has(mark.of)) ||
          (node.do || node.part === 'form') && reads(node)) {
        issues.push('Sources are read only. Source values cannot be written to entries or widget state.');
      }
      Object.values(node).forEach(visit);
    };
    if (names.size) visit(recipe.view);
    issues.push(...problems(fillSources(recipe, sources)));
    return issues.length ? { ok: false, problems: issues.slice(0, 20) } : { ok: true, recipe };
  }
  return {
    ok: false,
    problems: parsed.error.issues.slice(0, 20).map(({ path, message }) => (path.length ? path.join('.') + ': ' : '') + message),
  };
}

// Advice for new drafts only. A stored widget is never refused for its looks.
export function lookProblems({ view }: Recipe) {
  const found = new Set<string>();
  const plain = (item?: Color) => item && typeof item === 'object' ? item.otherwise : item;
  (function visit(item: Part) {
    if (item.part === 'row' || item.part === 'column') item.parts.forEach(visit);
    if (item.part !== 'drawing') return;
    for (const { press, name, fill, stroke } of item.shapes) {
      if (press && ['subtle', 'card'].includes(plain(fill) ?? '') && ['subtle', 'card', 'none'].includes(plain(stroke) ?? 'none')) {
        found.add(`"${name}" can be pressed but is hardly visible on a card: use "shade" or a stronger colour instead`);
      }
    }
  })(view);
  return [...found].slice(0, 20);
}

export const recipeFormat = () => z.toJSONSchema(recipeSchema, { io: 'input', reused: 'ref' });
