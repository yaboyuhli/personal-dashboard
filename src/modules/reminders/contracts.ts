import { z } from 'zod';
import { dueAt, dueInput } from '../../shared/dates.ts';
import type { Operation } from '../../shared/modules.ts';

const id = z.uuid();
const fields = { title: z.string().trim().min(1).max(200), due_at: dueInput };
const reminder = z.strictObject({
  id, title: fields.title, due_at: dueAt, done: z.boolean(),
});

export default [{
  name: 'reminders.list',
  input: z.null(),
  output: z.array(reminder),
  permission: 'reminders.read',
  risk: 'read',
}, {
  name: 'reminders.add',
  input: z.strictObject(fields),
  output: z.null(),
  permission: 'reminders.write',
  risk: 'write',
}, {
  name: 'reminders.edit',
  input: z.strictObject({ id, ...fields }),
  output: z.null(),
  permission: 'reminders.write',
  risk: 'write',
}, {
  name: 'reminders.complete',
  input: z.strictObject({ id }),
  output: z.null(),
  permission: 'reminders.write',
  risk: 'write',
}, {
  name: 'reminders.remove',
  input: z.strictObject({ id }),
  output: z.null(),
  permission: 'reminders.write',
  risk: 'write',
}] as const satisfies readonly Operation[];

export type Reminder = z.infer<typeof reminder>;
