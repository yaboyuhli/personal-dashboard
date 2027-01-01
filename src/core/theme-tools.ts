import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { Operation } from '../shared/modules.ts';
import {
  activeTheme, builtInThemes, checkReadability, defaultThemes, themeCollectionSchema, themeSchema, type Theme, type ThemeCollection,
} from '../shared/themes.ts';

// What an assistant may do with themes: read how they are built and leave one draft. The user sees the
// draft as a preview and keeps or discards it; the assistant cannot do either.
export const themePermissions: readonly (readonly [string, string])[] = [['themes.build', 'Read your themes and design new ones for you to try']];
export const themeOperationLabels: readonly (readonly [string, string])[] = [
  ['themes.format', 'Read how to design a theme: call this before the first draft'],
  ['themes.list', 'Read the theme in use and the names of the others'],
  ['themes.draft', 'Show the user a theme as a preview that they can keep or discard'],
];

const guide = `A theme is plain data in the given JSON format: colours for a light and a dark mode, two fonts, corner radius, glow and an optional moving background (backdrop). It never contains code, web addresses or pictures.

1. Design both modes. In the light mode the background and cards are light and the text is dark; in the dark mode the other way round.
2. Text needs a contrast of 4.5 on background and card, and the accent colour needs it too, because links use it. If the draft is refused, correct every problem in the answer and send it again.
3. backdrop is what moves behind the cards. It has one to three layers. "flame" is real fire across the window's width: size is its height in percent, amount how closed it is, and colours run from the hot core to the cool tips (blue or green fire works too). "aurora" is northern lights, curtains of light with rays: size is the height of the rays in percent, amount how much of the sky they fill, and colours run from the lower edge upwards. "wave" is water or dunes, rows of waves rising from the bottom edge: size is the height of the nearest and the farthest row in percent, amount the number of rows from 2 to 8 (5 looks good), sway how high the crests are, speed how fast they roll, and colours run from far (close to the background) to near (strongest); blend "normal" suits it. "grid" is a glowing perspective floor running toward the viewer up to a horizon: size is the floor height in percent (5 to 100), amount line density, speed how fast it runs, sway a gentle bend, and colours run from the horizon to the front. A theme can have one of these four. The other shapes are single pieces: glow, dot, streak, flake, petal, bubble, star, ember, code (a column of characters, for falling code: direction 180, spin 0, size is its height, 70 to 210) and link (drifting points joined by thin lines when near, at most 120 points). direction 0 moves up, 180 down. Combine layers for depth, for example far small pieces and a few near big ones. Optional backdrop.react ("none", "push", "pull", "light") lets the background answer the pointer gently.
4. Optional frame ("soft", "tech", "holo") styles cards and dialogs: "soft" is the default, "tech" adds sharp corners, accent borders and corner marks, and "holo" adds a gradient edge that follows the pointer.
5. Text never lies on the moving background, so it may be strong. Still choose calm speeds: people work in front of it.
6. The user sees the draft at once and keeps or discards it. You cannot do that for them. To change a theme, send the whole theme again.`;

const draft = z.record(z.string(), z.unknown());
const output = {
  'themes.format': z.strictObject({ guide: z.string(), format: z.record(z.string(), z.unknown()), example: themeSchema }),
  'themes.list': z.strictObject({ current: themeSchema, others: z.array(z.string()) }),
  'themes.draft': z.discriminatedUnion('shown', [
    z.strictObject({ shown: z.literal(true) }),
    z.strictObject({ shown: z.literal(false), problems: z.array(z.string()) }),
  ]),
};

export function checkTheme(input: unknown): { theme: Theme } | { problems: string[] } {
  const parsed = themeSchema.safeParse(input);
  if (!parsed.success) {
    return { problems: parsed.error.issues.slice(0, 20).map(({ path, message }) => (path.length ? path.join('.') + ': ' : '') + message) };
  }
  const problems = checkReadability(parsed.data).map(({ mode, role, key, suggestion }) =>
    `${mode}: ${role} is hard to read on the background or card` +
    (suggestion ? `; ${mode}.${key} could be ${suggestion}` : '; choose background and card closer to each other'));
  return problems.length ? { problems } : { theme: parsed.data };
}

// Unreadable themes use the default collection.
export function readThemeCollection(database: DatabaseSync): ThemeCollection {
  const stored = database.prepare('SELECT themes FROM core_themes WHERE id = 1').get()?.themes;
  try {
    const parsed = typeof stored === 'string' && themeCollectionSchema.safeParse(JSON.parse(stored));
    if (parsed && parsed.success) return parsed.data;
  } catch {
    // Same as no themes.
  }
  return { ...defaultThemes, themes: [] };
}

// Two themes with one name could not be told apart in Settings.
export function freeThemeName(name: string, collection: ThemeCollection) {
  const taken = new Set([...builtInThemes, ...collection.themes].map(({ theme }) => theme.name.toLowerCase()));
  let free = name;
  for (let number = 2; taken.has(free.toLowerCase()); number++) free = name.slice(0, 36).trim() + ' ' + number;
  return free;
}

export function readThemeDraft(database: DatabaseSync): Theme | null {
  const stored = database.prepare('SELECT theme FROM core_theme_draft WHERE id = 1').get()?.theme;
  try {
    const parsed = typeof stored === 'string' && themeSchema.safeParse(JSON.parse(stored));
    return parsed && parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function removeThemeDraft(database: DatabaseSync) {
  database.prepare('DELETE FROM core_theme_draft').run();
}

export function themeTools(database: DatabaseSync, changed: () => void) {
  const operation = (name: keyof typeof output, risk: Operation['risk'], input: z.ZodType, run: (input: unknown) => unknown, onSaved?: () => void) =>
    ({ name, permission: 'themes.build', risk, input, output: output[name], run, onSaved });
  return [
    operation('themes.format', 'read', z.null(), () => ({
      guide, format: z.toJSONSchema(themeSchema, { io: 'input', reused: 'ref' }), example: builtInThemes.find(({ id }) => id === 'ember')!.theme,
    })),
    operation('themes.list', 'read', z.null(), () => {
      const collection = readThemeCollection(database);
      const current = activeTheme(collection);
      const all = [...builtInThemes, ...collection.themes];
      return { current: current.theme, others: all.filter(({ id }) => id !== current.id).map(({ theme }) => theme.name) };
    }),
    operation('themes.draft', 'draft', z.strictObject({ theme: draft }), input => {
      const checked = checkTheme((input as { theme: unknown }).theme);
      if ('problems' in checked) return { shown: false, problems: checked.problems };
      database.prepare('INSERT INTO core_theme_draft VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET theme = excluded.theme')
        .run(JSON.stringify(checked.theme));
      return { shown: true };
    }, changed),
  ];
}
