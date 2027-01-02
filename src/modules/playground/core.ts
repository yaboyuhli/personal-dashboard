import { randomUUID } from 'node:crypto';
import type { Database } from '../../shared/database.ts';
import type { Handlers } from '../../shared/modules.ts';
import type operations from './contracts.ts';
import { checkRecipe, lookProblems, entryLimit, entryProblem, entrySizeLimit, missingField, recipeFormat, recipeSchema, sameEntryKey, valuesProblem, type Collection, type Recipe, type Scalar } from './recipe.ts';
import { example, guide } from './guide.ts';

const widgetLimit = 100;
const undoLimit = 20;
const savedSizeLimit = 8 * 1024 * 1024; // all entries of one widget

// "recipe" is what Home shows and only the user changes it. "draft" is what the Playground shows.
export const migrations = [
  `CREATE TABLE playground_widgets (
    id TEXT PRIMARY KEY,
    draft TEXT NOT NULL,
    recipe TEXT,
    field_types TEXT NOT NULL,
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT`,
  `CREATE TABLE playground_undo (
    number INTEGER PRIMARY KEY,
    widget_id TEXT NOT NULL REFERENCES playground_widgets(id) ON DELETE CASCADE,
    draft TEXT NOT NULL
  ) STRICT`,
  'CREATE INDEX playground_undo_widget ON playground_undo (widget_id, number)',
  `CREATE TABLE playground_entries (
    id TEXT PRIMARY KEY,
    widget_id TEXT NOT NULL REFERENCES playground_widgets(id) ON DELETE CASCADE,
    collection TEXT NOT NULL,
    entry TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT`,
  'CREATE INDEX playground_entries_widget ON playground_entries (widget_id, created_at)',
];

function readWidget(database: Database, id: string) {
  const row = database.prepare('SELECT draft, recipe, field_types FROM playground_widgets WHERE id = ?').get(id);
  if (!row) throw new Error('Widget does not exist');
  return {
    draft: String(row.draft), recipe: row.recipe === null ? null : String(row.recipe),
    types: JSON.parse(String(row.field_types)) as FieldTypes,
  };
}

// A stored recipe that can no longer be read must not hide the other widgets.
function readRecipe(text: string): Recipe | undefined {
  try {
    const recipe = recipeSchema.parse(JSON.parse(text));
    return recipe.data.some(item => 'source' in item) || checkRecipe(recipe).ok ? recipe : undefined;
  } catch {
    return undefined;
  }
}

// Entries belong to what is on Home. A draft only has sample data.
function collectionOf(database: Database, id: string, name: string) {
  const { recipe } = readWidget(database, id);
  const found = (recipe === null ? undefined : readRecipe(recipe))?.data.find(item => item.id === name);
  if (!found) throw new Error('This data does not exist');
  if ('source' in found) throw new Error('Sources are read only');
  return found;
}

type FieldTypes = Record<string, string>;

// Every field that was ever on Home keeps its type, because its saved values stay stored even when
// a later recipe leaves it out. Another type would overwrite them, so it needs another field id.
function fieldTypes(before: FieldTypes, { data }: Recipe): { types: FieldTypes } | { problem: string } {
  const types = { ...before };
  for (const item of data) {
    if ('source' in item) {
      if (Object.keys(types).some(key => key.startsWith(item.id + '.'))) {
        return { problem: `"${item.id}" has held widget entries and cannot become a source` };
      }
      continue;
    }
    const { id, fields } = item;
    for (const field of fields) {
      const key = `${id}.${field.id}`;
      if (types[key] && types[key] !== field.type) {
        return { problem: `"${field.id}" in "${id}" already holds saved values of the type ${types[key]}: use a new field id for ${field.type}` };
      }
      types[key] = field.type;
    }
  }
  return { types };
}

// The window turns "today" into the user's local day; the assistant must give a real date.
function savedDates({ fields }: { fields: readonly { id: string; type: string }[] }, values: Record<string, Scalar>) {
  if (fields.some(({ id, type }) => type === 'date' && values[id] === 'today')) throw new Error('A saved date must be a real date');
}

function matchingEntry(database: Database, widget: string, collection: Collection, values: Record<string, Scalar>, except = '') {
  if (!collection.replace_by) return;
  const rows = database.prepare('SELECT id, entry FROM playground_entries WHERE widget_id = ? AND collection = ? AND id <> ? ORDER BY created_at DESC, id DESC')
    .all(widget, collection.id, except);
  for (const row of rows) {
    const stored = JSON.parse(String(row.entry)) as Record<string, Scalar>;
    if (sameEntryKey(collection, stored, values)) return { id: String(row.id), values: stored };
  }
}

function entryText(values: Record<string, Scalar>) {
  const text = JSON.stringify(values);
  if (text.length > entrySizeLimit) throw new Error('Entry is too large');
  return text;
}

function insertEntries(database: Database, id: string, entries: { collection: string; values: Record<string, Scalar> }[]) {
  if (!entries.length) return;
  const texts = entries.map(({ values }) => entryText(values));
  const saved = database.prepare('SELECT count(id) AS count, sum(length(entry)) AS size FROM playground_entries WHERE widget_id = ?').get(id)!;
  if (Number(saved.count) + entries.length > entryLimit ||
      texts.reduce((size, text) => size + [...text].length, Number(saved.size)) > savedSizeLimit) {
    throw new Error('This widget is full');
  }
  const insert = database.prepare('INSERT INTO playground_entries (id, widget_id, collection, entry, created_at) VALUES (?, ?, ?, ?, ?)');
  const now = Date.now();
  entries.forEach(({ collection }, index) => {
    insert.run(randomUUID(), id, collection, texts[index], new Date(now + index).toISOString());
  });
}

export default {
  'playground.format': (_, { sources = [] }) => ({ guide: [guide, ...sources.map(source =>
    `${source.id} (${source.name}): ${source.fields.map(field => `${field.id} (${field.type})`).join(', ')}`)].join('\n'), format: recipeFormat() as Record<string, unknown>, example }),
  'playground.list': (_, { database }) => database
    .prepare('SELECT id, draft, recipe, updated_at FROM playground_widgets ORDER BY updated_at DESC, id').all()
    .map(row => {
      const recipe = readRecipe(String(row.draft));
      return {
        id: String(row.id), title: recipe?.title ?? '', icon: recipe?.icon ?? '',
        added: row.recipe !== null, changed: row.recipe !== null && row.recipe !== row.draft, updated_at: String(row.updated_at),
      };
    }),
  'playground.read': ({ id }, { database }) => ({ id, recipe: recipeSchema.parse(JSON.parse(readWidget(database, id).draft)) }),
  'playground.draft': ({ id, recipe }, { database, sources }) => {
    const checked = checkRecipe(recipe, sources);
    if (!checked.ok) return { saved: false as const, problems: checked.problems };
    const draft = JSON.stringify(checked.recipe);
    const now = new Date().toISOString();
    return database.transaction(() => {
      const old = id === null ? undefined : readRecipe(readWidget(database, id).draft);
      const accepted = old ? lookProblems(old) : []; // only what this draft makes worse
      const looks = lookProblems(checked.recipe).filter(problem => !accepted.includes(problem));
      if (looks.length) return { saved: false as const, problems: looks };
      if (id === null) {
        const count = Number(database.prepare('SELECT count(id) AS count FROM playground_widgets').get()!.count);
        if (count >= widgetLimit) return { saved: false as const, problems: [`There can be at most ${widgetLimit} widgets`] };
        const created = randomUUID();
        database.prepare('INSERT INTO playground_widgets (id, draft, recipe, field_types, state, updated_at) VALUES (?, ?, NULL, ?, ?, ?)')
          .run(created, draft, '{}', '{}', now);
        return { saved: true as const, id: created };
      }
      const { draft: before, types } = readWidget(database, id);
      const next = fieldTypes(types, checked.recipe);
      if ('problem' in next) return { saved: false as const, problems: [next.problem] };
      if (before !== draft) {
        database.prepare('INSERT INTO playground_undo (widget_id, draft) VALUES (?, ?)').run(id, before);
        const oldest = database.prepare('SELECT number FROM playground_undo WHERE widget_id = ? ORDER BY number DESC LIMIT 1 OFFSET ?')
          .get(id, undoLimit);
        if (oldest) database.prepare('DELETE FROM playground_undo WHERE widget_id = ? AND number <= ?').run(id, oldest.number);
        database.prepare('UPDATE playground_widgets SET draft = ?, updated_at = ? WHERE id = ?').run(draft, now, id);
      }
      return { saved: true as const, id };
    });
  },
  'playground.undo': ({ id }, { database }) => database.transaction(() => {
    readWidget(database, id);
    const last = database.prepare('SELECT number, draft FROM playground_undo WHERE widget_id = ? ORDER BY number DESC LIMIT 1').get(id);
    if (!last) return false;
    if (!readRecipe(String(last.draft))) throw new Error('The previous draft cannot be read');
    database.prepare('UPDATE playground_widgets SET draft = ?, updated_at = ? WHERE id = ?').run(last.draft, new Date().toISOString(), id);
    database.prepare('DELETE FROM playground_undo WHERE number = ?').run(last.number);
    return true;
  }),
  // Takes the recipe the user was looking at, so a draft that changed meanwhile is not added unseen.
  'playground.add_to_home': ({ id, recipe }, { database, sources }) => database.transaction(() => {
    const checked = checkRecipe(recipe, sources);
    if (!checked.ok) throw new Error(checked.problems[0]);
    const widget = readWidget(database, id);
    const draft = readRecipe(widget.draft);
    if (!draft || JSON.stringify(draft) !== JSON.stringify(recipe)) throw new Error('The draft has changed');
    const next = fieldTypes(widget.types, draft); // an undone draft may be older than the one on Home
    if ('problem' in next) throw new Error(next.problem);
    const knownFields = Object.keys(widget.types);
    const hasEntries = database.prepare('SELECT 1 FROM playground_entries WHERE widget_id = ? AND collection = ? LIMIT 1');
    const samples = draft.data.flatMap(item => {
      if ('source' in item) return [];
      const { id: collection, keep_samples, samples } = item;
      // Field types remember data even after it is removed from Home and its entries are emptied.
      if (!keep_samples || knownFields.some(key => key.startsWith(`${collection}.`)) || hasEntries.get(id, collection)) return [];
      return (samples ?? []).map(values => ({ collection, values }));
    });
    insertEntries(database, id, samples);
    const text = JSON.stringify(draft);
    database.prepare('UPDATE playground_widgets SET draft = ?, recipe = ?, field_types = ? WHERE id = ?')
      .run(text, text, JSON.stringify(next.types), id);
    return null;
  }),
  'playground.home': (_, { database }) => database
    .prepare('SELECT id, recipe, state FROM playground_widgets WHERE recipe IS NOT NULL ORDER BY id').all()
    .flatMap(row => {
      const recipe = readRecipe(String(row.recipe));
      return recipe ? [{ id: String(row.id), recipe, state: JSON.parse(String(row.state)) as Record<string, Scalar> }] : [];
    }),
  'playground.keep_state': ({ id, state }, { database }) => {
    readWidget(database, id);
    database.prepare('UPDATE playground_widgets SET state = ? WHERE id = ?').run(entryText(state), id);
    return null;
  },
  // Fields that a newer recipe no longer names are returned as they are stored: the widget ignores them.
  'playground.entries': ({ id }, { database }) => {
    readWidget(database, id);
    return database.prepare('SELECT id, collection, entry, created_at FROM playground_entries WHERE widget_id = ? ORDER BY created_at, id').all(id)
      .map(row => ({
        id: String(row.id), collection: String(row.collection),
        values: JSON.parse(String(row.entry)) as Record<string, Scalar>, created_at: String(row.created_at),
      }));
  },
  'playground.add_entry': ({ id, collection, values }, { database }) => database.transaction(() => {
    const target = collectionOf(database, id, collection);
    const problem = entryProblem(target, values);
    if (problem) throw new Error(problem);
    savedDates(target, values);
    const match = matchingEntry(database, id, target, values);
    if (match) {
      const text = entryText({ ...match.values, ...values });
      const size = database.prepare('SELECT sum(length(entry)) AS size FROM playground_entries WHERE widget_id = ? AND id <> ?').get(id, match.id);
      if (Number(size?.size) + [...text].length > savedSizeLimit) throw new Error('This widget is full');
      database.prepare('UPDATE playground_entries SET entry = ? WHERE id = ?').run(text, match.id);
    } else {
      insertEntries(database, id, [{ collection, values }]);
    }
    return null;
  }),
  'playground.edit_entry': ({ id, entry, values }, { database }) => database.transaction(() => {
    const row = database.prepare('SELECT collection, entry FROM playground_entries WHERE id = ? AND widget_id = ?').get(entry, id);
    if (!row) throw new Error('Entry does not exist');
    const collection = collectionOf(database, id, String(row.collection));
    const stored = JSON.parse(String(row.entry)) as Record<string, Scalar>;
    const problem = valuesProblem(collection, values) ?? missingField(collection, { ...stored, ...values });
    if (problem) throw new Error(problem);
    savedDates(collection, values);
    if (matchingEntry(database, id, collection, { ...stored, ...values }, entry)) {
      throw new Error('An entry already has these replacement field values');
    }
    entryText(Object.fromEntries(collection.fields.map(({ id }) => [id, values[id] ?? stored[id] ?? null])));
    // Values of fields the recipe no longer names stay stored, so they can come back.
    database.prepare('UPDATE playground_entries SET entry = ? WHERE id = ?').run(JSON.stringify({ ...stored, ...values }), entry);
    return null;
  }),
  'playground.remove_entry': ({ id, entry }, { database }) => {
    const change = database.prepare('DELETE FROM playground_entries WHERE id = ? AND widget_id = ?').run(entry, id);
    if (!change.changes) throw new Error('Entry does not exist');
    return null;
  },
  'playground.delete_forever': ({ id }, { database }) => {
    const change = database.prepare('DELETE FROM playground_widgets WHERE id = ?').run(id);
    if (!change.changes) throw new Error('Widget does not exist');
    return null;
  },
} satisfies Handlers<typeof operations>;
