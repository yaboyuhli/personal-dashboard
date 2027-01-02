import { z } from 'zod';
import { iconNames } from './icons.ts';

export const welcomeModes = ['every start', 'once a day', 'never'] as const;
export const wordModes = ['one a day', 'new at every start'] as const;
export const wordKinds = ['quote', 'wisdom', 'hadith'] as const;
export const liveChips = ['tasks', 'calendar', 'reminders', 'notes', 'date', 'clock'] as const;
const nonblank = (limit: number) => z.string().max(limit).refine(value => !!value.trim(), 'Enter text.');
const entry = z.strictObject({
  text: nonblank(12000),
  author: z.string().max(240).optional(),
  source: z.string().max(1000).optional(),
  grading: z.string().max(240).optional(),
  original: nonblank(12000).optional(),
  link: z.url({ protocol: /^https?$/ }).max(2048).optional(),
});
export type WelcomeEntry = z.infer<typeof entry>;
// What the welcome shows: the kind of its list names it, such as "Narration of the day".
export type ShownWord = WelcomeEntry & { kind?: typeof wordKinds[number] };
export const wordListSchema = z.strictObject({
  name: nonblank(80),
  kind: z.enum(wordKinds),
  enabled: z.boolean(),
  entries: z.array(entry).max(500),
}).superRefine((list, context) => {
  list.entries.forEach((word, index) => {
    if (list.kind === 'hadith' && !word.source?.trim()) {
      context.addIssue({ code: 'custom', path: ['entries', index, 'source'], message: 'A hadith requires a source.' });
    }
    if (list.kind !== 'hadith' && word.grading !== undefined) {
      context.addIssue({ code: 'custom', path: ['entries', index, 'grading'], message: 'Only hadith entries can have a grading.' });
    }
  });
});
export type WelcomeList = z.infer<typeof wordListSchema>;
const chip = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(liveChips) }),
  z.strictObject({ kind: z.literal('page'), page: nonblank(80) }),
  z.strictObject({ kind: z.literal('custom'), text: nonblank(40), icon: z.enum(iconNames) }),
]);
export const welcomeLimit = 256 * 1024;
export const welcomeSchema = z.strictObject({
  version: z.literal(1),
  mode: z.enum(welcomeModes),
  words: z.enum(wordModes),
  orbit: z.array(chip).max(8),
  lists: z.array(wordListSchema).max(30),
  hiddenBuiltIns: z.array(nonblank(80)).max(30),
}).refine(value => new TextEncoder().encode(JSON.stringify(value)).length <= welcomeLimit,
  'Welcome settings can use up to 256 KB.');
export type WelcomeSettings = z.infer<typeof welcomeSchema>;
export type WelcomeChip = z.infer<typeof chip>;
export const defaultWelcome: WelcomeSettings = {
  version: 1, mode: 'every start', words: 'one a day',
  orbit: [{ kind: 'tasks' }, { kind: 'calendar' }, { kind: 'reminders' }, { kind: 'notes' }, { kind: 'clock' }],
  lists: [], hiddenBuiltIns: [],
};

export function shouldWelcome(last: string | undefined, now: Date) {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const date = String(now.getDate()).padStart(2, '0');
  const day = `${year}-${month}-${date}`;
  return { show: last !== day, day };
}

export function wordsOfDay(entries: readonly WelcomeEntry[], now: Date, offset = 0) {
  const civilDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
  const index = (civilDay + offset) % entries.length;
  return entries[(index + entries.length) % entries.length];
}

export function pasteWelcomeWords(input: string): WelcomeEntry[] {
  return input.split(/\r\n?|\n/).filter(line => line.trim()).map(line => {
    const [text, author, ...source] = line.split('|');
    return { text: text.trim(), author: author?.trim(), source: source.length ? source.join('|').trim() : undefined };
  });
}
