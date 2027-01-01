import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Approval } from './bridge';
import type { CoreModule } from './module-types';

export function gateway(modules: CoreModule[]) {
  const permissions = new Map<string, boolean>(modules.flatMap(module =>
    module.manifest.permissions.map(name => [name, false] as const)));
  const operations = modules.flatMap(module => module.operations ?? []);
  // AI providers accept only these characters, so tools use `_` where operations use `.`.
  const toolName = (name: string) => name.replaceAll('.', '_');
  const byTool = new Map(operations.map(op => [toolName(op.name), op]));
  if (byTool.size !== operations.length) throw new Error('Duplicate tool name');
  for (const name of byTool.keys()) {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(name)) throw new Error('Invalid tool name: ' + name);
  }

  const pending = new Map<string, {
    prompt: Approval;
    expires: number;
    finish(approved: boolean): void;
  }>();

  function decide(id: string, approved: boolean) {
    const request = pending.get(id);
    if (!request) return false;
    pending.delete(id);
    const valid = Date.now() < request.expires;
    request.finish(valid && approved);
    return valid;
  }

  return {
    permissions,
    decide,
    approvals: () => [...pending.values()].map(entry => entry.prompt),
    tools: () => operations.map(op => ({
      name: toolName(op.name), description: op.description, inputSchema: z.toJSONSchema(op.input),
    })),
    async call(tool: string, input: unknown, signal: AbortSignal) {
      const op = byTool.get(tool);
      if (!op) throw new Error('Unknown tool');
      if (!permissions.get(op.permission)) throw new Error('Permission denied');
      const args = op.input.parse(input);
      if (op.risk === 'write' || op.risk === 'external') {
        // One prompt at a time: a flood could make the user click the wrong one.
        if (pending.size > 0) throw new Error('Another approval is waiting');
        const id = randomUUID();
        const approved = await new Promise<boolean>(resolve => {
          const expires = Date.now() + 30_000;
          const cancel = () => { decide(id, false); };
          const timer = setTimeout(cancel, 30_000);
          pending.set(id, {
            prompt: { id, name: op.name, args }, expires,
            finish(approved) {
              clearTimeout(timer);
              signal.removeEventListener('abort', cancel);
              resolve(approved);
            },
          });
          signal.addEventListener('abort', cancel, { once: true });
          if (signal.aborted) cancel();
        });
        if (!approved) throw new Error('Approval refused or expired');
      }
      if (signal.aborted || !permissions.get(op.permission)) throw new Error('Permission denied');
      return op.run(args);
    },
  };
}
