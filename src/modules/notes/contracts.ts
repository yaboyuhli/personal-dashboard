import { z } from 'zod';
import type { Operation } from '../../shared/modules.ts';

const noteSummary = z.object({
  id: z.uuid(),
  title: z.string(),
  preview: z.string(),
  updated_at: z.iso.datetime(),
});

const note = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

const title = z.string().trim().min(1).max(200);
const body = z.string().max(20_000);

export default [{
  name: 'notes.list',
  input: z.null(),
  output: z.array(noteSummary),
  permission: 'notes.read',
  risk: 'read',
}, {
  name: 'notes.get',
  input: z.strictObject({ id: z.uuid() }),
  output: note,
  permission: 'notes.read',
  risk: 'read',
}, {
  name: 'notes.add',
  input: z.strictObject({ title, body }),
  output: note,
  permission: 'notes.write',
  risk: 'write',
}, {
  name: 'notes.update',
  input: z.strictObject({ id: z.uuid(), title, body, updated_at: z.iso.datetime() }),
  output: note,
  permission: 'notes.write',
  risk: 'write',
}, {
  name: 'notes.remove',
  input: z.strictObject({ id: z.uuid() }),
  output: z.null(),
  permission: 'notes.write',
  risk: 'write',
}] as const satisfies readonly Operation[];

export type NoteSummary = z.infer<typeof noteSummary>;
export type Note = z.infer<typeof note>;
