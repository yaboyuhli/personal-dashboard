import { matchesType, weekdays, type Action, type Collection, type Color, type Condition, type Field, type Part, type PlainColor, type Recipe, type DisplayRecipe, type Scalar, type Text, type Value } from './recipe.ts';
import { musclesNamed } from './body.ts';

export type Entries = readonly {
  id: string;
  collection: string;
  values: Record<string, Scalar>;
  created_at: string;
}[];

export type Context = {
  recipe: DisplayRecipe;
  entries: Entries;
  state: Record<string, Scalar>;
  now: Date;
};

type Cache = {
  today: string;
  weekStart: string;
  weekEnd: string;
  lastWeekStart: string;
  lastWeekEnd: string;
  collections: Map<string, Collection>;
  fields: Map<string, Map<string, Field>>;
  byCollection: Map<string, Entries[number][]> | null;
  selected: Map<string, Entries[number][]>;
  values: Map<string, Scalar>;
  numberFormat: Intl.NumberFormat | null;
};

const caches = new WeakMap<Context, Cache>();

const themeColorVars: Record<PlainColor extends string ? Exclude<PlainColor, `#${string}`> : never, string> = {
  accent: 'var(--accent)',
  on_accent: 'var(--text-on-accent)',
  glow: 'color-mix(in srgb, var(--accent) 50%, var(--surface-card))',
  text: 'var(--text-primary)',
  muted: 'var(--text-secondary)',
  card: 'var(--surface-card)',
  subtle: 'var(--surface-subtle)',
  shade: 'color-mix(in srgb, var(--text-primary) 18%, var(--surface-card))',
  danger: 'var(--danger)',
  none: 'transparent',
};

export function localDay(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function weekBounds(now: Date, shift = 0) {
  const offset = (now.getDay() + 6) % 7 - shift * 7; // Monday = 0, Sunday = 6
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset + 6);
  return { weekStart: localDay(start), weekEnd: localDay(end) };
}

function toLocalDay(value: Scalar, today: string): string | null {
  if (value === 'today') return today;
  if (typeof value !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : localDay(parsed);
}

function getCache(context: Context): Cache {
  let cache = caches.get(context);
  if (cache) return cache;
  const collections = new Map<string, Collection>();
  const fields = new Map<string, Map<string, Field>>();
  for (const col of context.recipe.data) {
    collections.set(col.id, col);
    fields.set(col.id, new Map(col.fields.map(f => [f.id, f])));
  }
  const { weekStart, weekEnd } = weekBounds(context.now);
  const { weekStart: lastWeekStart, weekEnd: lastWeekEnd } = weekBounds(context.now, -1);
  cache = {
    lastWeekStart, lastWeekEnd,
    today: localDay(context.now),
    weekStart,
    weekEnd,
    collections,
    fields,
    byCollection: null,
    selected: new Map(),
    values: new Map(),
    numberFormat: null,
  };
  caches.set(context, cache);
  return cache;
}

function entriesOf(context: Context, collectionId: string): Entries[number][] {
  const cache = getCache(context);
  if (!cache.byCollection) {
    const map = new Map<string, Entries[number][]>();
    for (const entry of context.entries) {
      let list = map.get(entry.collection);
      if (!list) {
        list = [];
        map.set(entry.collection, list);
      }
      list.push(entry);
    }
    cache.byCollection = map;
  }
  return cache.byCollection.get(collectionId) ?? [];
}

function fieldValue(field: Field | undefined, raw: Scalar | undefined): Scalar {
  if (!field || raw === undefined || raw === null) return null;
  return matchesType(field, raw) ? raw : null;
}

export function startState(recipe: Recipe, kept?: Record<string, Scalar>): Record<string, Scalar> {
  const result: Record<string, Scalar> = {};
  for (const item of recipe.state) {
    const candidate = kept && item.keep ? kept[item.id] : undefined;
    if (candidate !== undefined && candidate !== null && matchesType(item, candidate)) {
      result[item.id] = candidate;
    } else {
      result[item.id] = item.start;
    }
  }
  return result;
}

export function compare(
  a: Scalar,
  is: 'equal' | 'not_equal' | 'more' | 'less' | 'contains',
  b: Scalar,
): boolean {
  switch (is) {
    case 'equal':
      return a === b;
    case 'not_equal':
      return a !== b;
    case 'more':
      if (a === null || b === null) return false;
      if (typeof a === 'number' && typeof b === 'number') return a > b;
      if (typeof a === 'string' && typeof b === 'string') return a > b;
      return false;
    case 'less':
      if (a === null || b === null) return false;
      if (typeof a === 'number' && typeof b === 'number') return a < b;
      if (typeof a === 'string' && typeof b === 'string') return a < b;
      return false;
    case 'contains':
      return typeof a === 'string' && typeof b === 'string' && a.toLowerCase().includes(b.toLowerCase());
  }
}

export function select(context: Context, collectionId: string, where?: readonly Condition[]): Entries[number][] {
  const base = entriesOf(context, collectionId);
  if (!where || where.length === 0) return base;
  const cache = getCache(context);
  const key = `${collectionId}:${JSON.stringify(where)}`;
  const cached = cache.selected.get(key);
  if (cached) return cached;

  const colFields = cache.fields.get(collectionId);
  const resolved = where.map(cond => {
    const fieldDef = colFields?.get(cond.field);
    const target = valueOf(context, cond.value ?? null);
    return { cond, fieldDef, target };
  });

  const result: Entries[number][] = [];
  for (const entry of base) {
    let ok = true;
    for (const { cond, fieldDef, target } of resolved) {
      const val = fieldValue(fieldDef, entry.values[cond.field]);
      if (cond.is === 'today' || cond.is === 'through_today') {
        const day = toLocalDay(val, cache.today);
        if (day === null || (cond.is === 'today' ? day !== cache.today : day > cache.today)) { ok = false; break; }
      } else if (cond.is === 'this_week' || cond.is === 'last_week') {
        const day = toLocalDay(val, cache.today);
        const [start, end] = cond.is === 'this_week' ? [cache.weekStart, cache.weekEnd] : [cache.lastWeekStart, cache.lastWeekEnd];
        if (day === null || day < start || day > end) { ok = false; break; }
      } else if (cond.is === 'last_days') {
        const left = daysLeft(context, val);
        if (left === null || typeof target !== 'number' || left > 0 || left <= -Math.floor(target)) { ok = false; break; }
      } else if (cond.is === 'this_month') {
        if (toLocalDay(val, cache.today)?.slice(0, 7) !== cache.today.slice(0, 7)) { ok = false; break; }
      } else {
        let lhs = val;
        let rhs = target;
        if (fieldDef?.type === 'date' && (lhs === 'today' || rhs === 'today')) {
          lhs = toLocalDay(lhs, cache.today);
          rhs = toLocalDay(rhs, cache.today);
        }
        if (!compare(lhs, cond.is, rhs)) { ok = false; break; }
      }
    }
    if (ok) result.push(entry);
  }

  cache.selected.set(key, result);
  return result;
}

export function bodyMarks(context: Context, marks: Extract<Part, { part: 'body' }>['marks']) {
  const colors = new Map<string, PlainColor>();
  for (const mark of marks) {
    for (const entry of select(context, mark.of, mark.where)) {
      for (const name of musclesNamed(entry.values[mark.muscle])) {
        if (!colors.has(name)) colors.set(name, mark.color);
      }
    }
  }
  return colors;
}

export function valueOf(context: Context, value: Value): Scalar {
  if (value === null || typeof value !== 'object') return value;
  if ('state' in value) return context.state[value.state] ?? null;

  const cache = getCache(context);
  const key = JSON.stringify(value);
  if (cache.values.has(key)) return cache.values.get(key)!;

  let out: Scalar = null;
  if ('today' in value) {
    const mondayIndex = (context.now.getDay() + 6) % 7;
    out = weekdays[(mondayIndex + 7 + (value.plus ?? 0)) % 7];
  } else if ('days_since' in value) {
    const field = cache.fields.get(value.days_since)?.get(value.field);
    let newest: string | null = null;
    for (const { values } of select(context, value.days_since, value.where)) {
      const day = toLocalDay(fieldValue(field, values[value.field]), cache.today);
      if (day !== null && day <= cache.today && (newest === null || day > newest)) newest = day;
    }
    if (newest !== null) out = calendarDays(newest, cache.today);
  } else if ('count' in value) {
    out = select(context, value.count, value.where).length;
  } else {
    const rows = select(context, value.of, value.where);
    const fieldDef = cache.fields.get(value.of)?.get(value.field);
    if (value.calculate === 'latest') {
      let newest: Entries[number] | null = null;
      let newestTime = -Infinity;
      for (const row of rows) {
        const t = Date.parse(row.created_at);
        const score = Number.isNaN(t) ? -Infinity : t;
        if (!newest || score > newestTime || (score === newestTime && row.created_at > newest.created_at)) {
          newest = row;
          newestTime = score;
        }
      }
      out = newest ? fieldValue(fieldDef, newest.values[value.field]) : null;
    } else if (value.calculate === 'mode') {
      const counts = new Map<Scalar, number>();
      for (const row of rows) {
        const choice = fieldValue(fieldDef, row.values[value.field]);
        if (choice !== null) counts.set(choice, (counts.get(choice) ?? 0) + 1);
      }
      let most = 0;
      for (const [choice, count] of counts) {
        if (count > most) { most = count; out = choice; }
        else if (count === most) out = null;
      }
    } else {
      let sum = 0;
      let count = 0;
      let min = Infinity;
      let max = -Infinity;
      for (const row of rows) {
        const v = fieldValue(fieldDef, row.values[value.field]);
        if (typeof v === 'number' && Number.isFinite(v)) {
          sum += v;
          count++;
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      if (count === 0) {
        out = value.calculate === 'sum' ? 0 : null;
      } else if (value.calculate === 'sum') {
        out = sum;
      } else if (value.calculate === 'average') {
        out = sum / count;
      } else if (value.calculate === 'lowest') {
        out = min;
      } else {
        out = max;
      }
    }
  }

  cache.values.set(key, out);
  return out;
}

function formatNumber(context: Context, n: number): string {
  const cache = getCache(context);
  if (!cache.numberFormat) {
    const lang = typeof document !== 'undefined' && document.documentElement.lang
      ? document.documentElement.lang
      : undefined;
    cache.numberFormat = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  }
  return cache.numberFormat.format(n);
}

// Sorted by one field; what has no value there comes last, either way.
export function sorted(context: Context, of: string, rows: readonly Entries[number][], { by, order }: { by: string; order: 'up' | 'down' }) {
  const { today, fields } = getCache(context);
  const field = fields.get(of)?.get(by);
  const key = ({ values }: Entries[number]) => {
    const value = fieldValue(field, values[by]);
    if (field?.type !== 'date') return value;
    const day = toLocalDay(value, today);
    return day && String(value).length > 10 ? `${day} ${new Date(String(value)).toISOString()}` : day; // the time counts within a day
  };
  const sign = order === 'up' ? 1 : -1;
  return rows.map(row => ({ row, value: key(row) })).sort(({ value: a }, { value: b }) => {
    if (a === null || b === null) return Number(a === null) - Number(b === null);
    return sign * (typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b) : Number(a) - Number(b));
  }).map(({ row }) => row);
}

// Date-only strings are parsed at UTC midnight, so clock changes do not change the count.
function calendarDays(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

// Whole days from today, below zero in the past.
export function daysLeft(context: Context, value: Scalar | undefined) {
  const { today } = getCache(context);
  const day = toLocalDay(value ?? null, today);
  return day === null ? null : calendarDays(today, day);
}

export type Share = { key: string; label: string; value: number; share: number };

// The whole divided by one field: sums of a number field, or how many entries. Biggest first; what comes
// after the seventh is put together, so that the parts always add up to the whole.
export function sharesOf(
  context: Context,
  { of, by, field, where }: Pick<Extract<Part, { part: 'shares' }>, 'of' | 'by' | 'field' | 'where'>,
  names: { blank: string; rest: string },
) {
  const byField = getCache(context).fields.get(of)?.get(by);
  const sums = new Map<Scalar, number>();
  for (const { values } of select(context, of, where)) {
    const amount = field === undefined ? 1 : values[field];
    if (typeof amount !== 'number' || !(amount > 0) || !Number.isFinite(amount)) continue;
    const saved = fieldValue(byField, values[by]);
    const group = saved === '' ? null : saved;
    sums.set(group, (sums.get(group) ?? 0) + amount);
  }
  const sorted = [...sums].sort((a, b) => b[1] - a[1]);
  const shown = (sorted.length > 8 ? sorted.slice(0, 7) : sorted).map(([group, value]) => ({
    key: typeof group + String(group), label: group === null ? names.blank : textOf(context, [group]), value,
  }));
  if (sorted.length > 8) {
    shown.push({ key: 'rest', label: names.rest, value: sorted.slice(7).reduce((sum, [, value]) => sum + value, 0) });
  }
  const biggest = Math.max(0, ...shown.map(({ value }) => value)); // measured against it, huge numbers stay finite
  const parts = shown.reduce((sum, { value }) => sum + value / biggest, 0);
  return {
    total: shown.reduce((sum, { value }) => sum + value, 0),
    shares: shown.map((entry): Share => ({ ...entry, share: entry.value / biggest / parts })),
  };
}

// One result for each value of a field, such as the average grade by subject. Highest first.
export function groupsOf(
  context: Context,
  { of, by, calculate, field, where }: Pick<Extract<Part, { part: 'groups' }>, 'of' | 'by' | 'calculate' | 'field' | 'where'>,
  blank: string,
) {
  const { today, fields } = getCache(context);
  const byField = fields.get(of)?.get(by);
  const groups = new Map<Scalar, { sum: number; count: number }>();
  for (const { values } of select(context, of, where)) {
    const amount = field === undefined ? 1 : values[field];
    if (typeof amount !== 'number' || !Number.isFinite(amount)) continue;
    const saved = fieldValue(byField, values[by]);
    const key = saved === '' ? null : byField?.type === 'date' ? toLocalDay(saved, today) : saved;
    const group = groups.get(key) ?? { sum: 0, count: 0 };
    groups.set(key, { sum: group.sum + amount, count: group.count + 1 });
  }
  return [...groups].map(([key, { sum, count }]) => ({
    key: typeof key + String(key),
    label: key === null ? blank : fieldText(context, of, by, key),
    value: calculate === 'average' ? sum / count : sum,
  })).sort((a, b) => b.value - a.value);
}

// A saved value as people write it: a date in words, the rest as it is.
export function fieldText(context: Context, of: string, name: string, value: Scalar) {
  const { today, fields } = getCache(context);
  if (fields.get(of)?.get(name)?.type !== 'date') return textOf(context, [value]);
  const day = toLocalDay(value, today);
  if (String(value).length > 10) { // with a time, shown as on the user's clock
    return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(String(value)));
  }
  return day === null ? '' : new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(day));
}

// One square for each day of the last weeks, this week included. Level 0 is nothing, 4 the fullest day.
export function daysOf(
  context: Context,
  { of, day: dayField, field, where, weeks, choices }: Pick<Extract<Part, { part: 'days' }>, 'of' | 'day' | 'field' | 'where' | 'weeks' | 'choices'>,
) {
  const { today, fields } = getCache(context);
  const sums = new Map<string, number>();
  const dailyChoices = new Map<string, string[]>();
  const choiceField = choices && fields.get(of)?.get(choices.field);
  for (const { values } of select(context, of, where)) {
    const day = toLocalDay(fieldValue(fields.get(of)?.get(dayField), values[dayField]), today);
    const amount = field === undefined ? 1 : values[field];
    if (day === null || day > today || typeof amount !== 'number' || !(amount > 0) || !Number.isFinite(amount)) continue;
    if (choices) {
      const choice = fieldValue(choiceField, values[choices.field]);
      if (typeof choice !== 'string') continue;
      const recent = dailyChoices.get(day) ?? [];
      recent.push(choice);
      dailyChoices.set(day, recent.slice(-2));
    }
    sums.set(day, (sums.get(day) ?? 0) + amount);
  }
  const { now } = context;
  const first = now.getDate() - (now.getDay() + 6) % 7 - (weeks - 1) * 7;
  const days = Array.from({ length: weeks * 7 }, (_, index) => {
    const day = localDay(new Date(now.getFullYear(), now.getMonth(), first + index));
    return { day, value: sums.get(day) ?? 0, future: day > today, ...(choices && { choices: dailyChoices.get(day) ?? [] }) };
  });
  const most = Math.max(...days.map(({ value }) => value));
  return days.map(entry => ({ ...entry, level: entry.value ? Math.max(1, Math.ceil(entry.value / most * 4)) : 0 }));
}

export function textOf(context: Context, text: Text): string {
  if (typeof text === 'string') return text;
  let out = '';
  for (const part of text) {
    const val = valueOf(context, part);
    if (val === null) continue;
    out += typeof val === 'number' ? formatNumber(context, val) : String(val);
  }
  return out;
}

function plainColorCss(color: PlainColor): string {
  if (color.startsWith('#')) return color;
  return themeColorVars[color as keyof typeof themeColorVars] ?? 'transparent';
}

export function colorOf(context: Context, color: Color): string {
  if (typeof color === 'string') return plainColorCss(color);
  for (const rule of color.rules) {
    if (compare(valueOf(context, rule.if), rule.is, valueOf(context, rule.than))) {
      return plainColorCss(rule.color);
    }
  }
  return plainColorCss(color.otherwise);
}

export function sampleEntries(recipe: Recipe, now: Date): Entries {
  const today = localDay(now);
  const out: Entries[number][] = [];
  for (const col of recipe.data) {
    if ('source' in col) continue;
    const samples = col.samples ?? [];
    const dateFields = new Set(col.fields.filter(f => f.type === 'date').map(f => f.id));
    for (let i = 0; i < samples.length; i++) {
      const values: Record<string, Scalar> = {};
      for (const [k, v] of Object.entries(samples[i])) {
        values[k] = dateFields.has(k) && v === 'today' ? today : v;
      }
      const created_at = new Date(now.getTime() - (samples.length - 1 - i) * 60_000).toISOString();
      out.push({ id: `sample:${col.id}:${i}`, collection: col.id, values, created_at });
    }
  }
  return out;
}

export function runActions(
  context: Context,
  actions: readonly Action[],
  random = Math.random,
) {
  const today = localDay(context.now);
  const statesById = new Map(context.recipe.state.map(s => [s.id, s]));
  const collectionsById = new Map(context.recipe.data.map(c => [c.id, c]));
  let nextState = context.state;
  let cur: Context = { ...context, state: nextState };
  const add: { collection: string; values: Record<string, Scalar> }[] = [];
  let celebrate = false;
  const picks: string[] = [];
  let emptyPick = false;

  for (const action of actions) {
    switch (action.do) {
      case 'celebrate': celebrate = true; break;
      case 'pick_random': {
        const texts = select(cur, action.from, action.where)
          .map(entry => entry.values[action.field])
          .filter((value): value is string => typeof value === 'string' && value !== '');
        const other = texts.filter(text => text !== nextState[action.state]);
        const candidates = other.length ? other : texts;
        const picked = candidates.length ? candidates[Math.floor(random() * candidates.length)] : undefined;
        if (picked === undefined) emptyPick = true;
        else picks.push(action.state);
        if (picked !== undefined && picked !== nextState[action.state]) {
          nextState = { ...nextState, [action.state]: picked };
          cur = { ...context, state: nextState };
        }
        break;
      }
      case 'set': {
        const def = statesById.get(action.state);
        const val = valueOf(cur, action.to);
        if (def && val !== null && matchesType(def, val)) {
          nextState = { ...nextState, [action.state]: val };
          cur = { ...context, state: nextState };
        }
        break;
      }
      case 'add_to': {
        const prev = typeof nextState[action.state] === 'number' ? (nextState[action.state] as number) : 0;
        const next = prev + action.amount;
        if (Number.isFinite(next)) {
          nextState = { ...nextState, [action.state]: next };
          cur = { ...context, state: nextState };
        }
        break;
      }
      case 'toggle': {
        nextState = { ...nextState, [action.state]: !Boolean(nextState[action.state]) };
        cur = { ...context, state: nextState };
        break;
      }
      case 'add_entry': {
        const col = collectionsById.get(action.to);
        const fieldMap = new Map(col?.fields.map(f => [f.id, f]) ?? []);
        const values: Record<string, Scalar> = {};
        for (const [key, expr] of Object.entries(action.values)) {
          let val = valueOf(cur, expr);
          if (fieldMap.get(key)?.type === 'date' && val === 'today') {
            val = today;
          }
          values[key] = val;
        }
        add.push({ collection: action.to, values });
        break;
      }
    }
  }

  return { state: nextState, add, celebrate: celebrate && (!emptyPick || picks.length > 0), picks };
}

export function sliderCommit(value: number | undefined, locked: boolean, save: boolean) {
  return {
    pending: locked ? value : undefined,
    value: !locked && save ? value : undefined,
  };
}

export function boardColumns(context: Context, part: Extract<Part, { part: 'board' }>) {
  const choices = context.recipe.data.find(({ id }) => id === part.of)
    ?.fields.find(({ id }) => id === part.column)?.choices ?? [];
  const columns = choices.map(label => ({ label, entries: [] as Entries[number][] }));
  for (const entry of select(context, part.of, part.where)) {
    const value = entry.values[part.column];
    const index = typeof value === 'string' ? choices.indexOf(value) : -1;
    columns[Math.max(0, index)]?.entries.push(entry);
  }
  return columns;
}
