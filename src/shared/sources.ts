import { z } from 'zod';
import type { Database } from './database.ts';

export type SourceValue = string | number | boolean | null;
export const sourceField = z.strictObject({
  id: z.string().regex(/^(?!constructor$)[a-z][a-z0-9_]{0,31}$/),
  name: z.string().trim().min(1).max(80),
  type: z.enum(['text', 'number', 'yesno', 'date', 'choice']),
  choices: z.array(z.string().trim().min(1).max(80)).min(1).max(30).optional(),
}).refine(field => (field.type === 'choice') === (field.choices !== undefined));

export type SourceInfo = {
  id: string;
  name: string;
  fields: readonly z.infer<typeof sourceField>[];
};
export type SourceRow = { id: string; values: Record<string, SourceValue> };
export type SourceContribution = Omit<SourceInfo, 'id'> & {
  read(database: Database): SourceRow[] | Promise<SourceRow[]>;
};
export type SourceResult = SourceInfo & { rows: SourceRow[] | null };
export const sourceLimit = 2_000;
export const sourceIds = z.array(z.string().regex(/^[a-z][a-z0-9]*$/)).max(100)
  .refine(ids => new Set(ids).size === ids.length);
export function sourceRows({ fields }: SourceInfo, rows: unknown) {
  const types = { text: z.string().max(2000), number: z.number(), yesno: z.boolean(), date: z.iso.date() };
  const row = z.strictObject(Object.fromEntries(fields.map(field => [field.id, (field.type === 'choice' ? z.enum(field.choices ?? []) : types[field.type]).nullable()])));
  return z.array(z.strictObject({ id: z.string().min(1).max(200), values: row })).max(sourceLimit)
    .refine(items => new Set(items.map(item => item.id)).size === items.length).parse(Array.isArray(rows) ? rows.slice(0, sourceLimit) : rows);
}
export function sourceDay(value: unknown) {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export function sourceTime(value: unknown, format: Intl.DateTimeFormat) {
  const date = typeof value === 'string' ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? format.format(date) : null;
}

export type SourceSnapshot = ReadonlyMap<string, SourceResult | null>;
export function selectSourceSnapshot(names: readonly string[], results?: SourceSnapshot, previous?: SourceSnapshot) {
  if (!names.length) return undefined;
  const next = new Map([...new Set(names)].filter(id => results?.has(id)).map(id => [id, results!.get(id)!]));
  return previous?.size === next.size && [...next].every(([id, result]) => previous.get(id) === result)
    ? previous : next;
}

export function reuseSourceResult(previous: SourceResult | null | undefined, next: SourceResult | null) {
  return previous !== undefined && JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
}
