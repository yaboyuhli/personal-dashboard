import type { Handlers } from '../../shared/modules.ts';
import type operations from './contracts.ts';

export default {
  'tasks.list': () => [],
} satisfies Handlers<typeof operations>;
