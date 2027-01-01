import { z } from 'zod';
import type { Operation } from '../../shared/modules.ts';

export default [{
  name: 'tasks.list',
  input: z.null(),
  output: z.tuple([]),
  permission: 'tasks.read',
  risk: 'read',
}] as const satisfies readonly Operation[];
