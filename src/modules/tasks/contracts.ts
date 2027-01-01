import { z } from 'zod';
import type { Operation } from '../../shared/modules.ts';

const dueAt = z.iso.datetime({ precision: 3 });
const dueInput = z.iso.datetime().regex(/:\d{2}:\d{2}(?:\.\d{1,3})?Z$/)
  .transform(value => new Date(value).toISOString());

const task = z.object({
  id: z.uuid(),
  title: z.string(),
  done: z.boolean(),
  created_at: z.iso.datetime(),
  due_at: dueAt.nullable(),
});

export default [{
  name: 'tasks.list',
  input: z.null(),
  output: z.array(task),
  permission: 'tasks.read',
  risk: 'read',
}, {
  name: 'tasks.add',
  input: z.strictObject({ title: z.string().trim().min(1).max(200), due_at: dueInput.optional() }),
  output: z.null(),
  permission: 'tasks.write',
  risk: 'write',
}, {
  name: 'tasks.setDone',
  input: z.strictObject({ id: z.uuid(), done: z.boolean() }),
  output: z.null(),
  permission: 'tasks.write',
  risk: 'write',
}, {
  name: 'tasks.setDue',
  input: z.strictObject({ id: z.uuid(), due_at: dueInput.nullable() }),
  output: z.null(),
  permission: 'tasks.write',
  risk: 'write',
}] as const satisfies readonly Operation[];

export type Task = z.infer<typeof task>;
