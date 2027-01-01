import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Operation } from '../shared/modules.ts';

type Executable = Operation & {
  run(input: unknown, signal: AbortSignal): unknown;
  onSaved?(): void; // runs as soon as the work is done, even if its result is then refused
};
type Permissions = {
  isGranted(name: string): boolean;
  set(name: string, granted: boolean): void;
};
type Approval = Readonly<{
  id: string;
  operation: string;
  risk: 'write' | 'external';
  input: unknown;
}>;
type Code = 'UNKNOWN_TOOL' | 'FORBIDDEN' | 'INVALID_INPUT' | 'APPROVAL_BUSY'
  | 'APPROVAL_EXPIRED' | 'APPROVAL_DENIED' | 'CANCELLED' | 'INVALID_OUTPUT' | 'FAILED';

export class GatewayError extends Error {
  readonly code: Code;

  constructor(code: Code) {
    super(code);
    this.name = 'GatewayError';
    this.code = code;
  }
}

function freezeInput(value: unknown, ancestors = new WeakSet<object>()): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))) return;
  if (typeof value !== 'object' || ancestors.has(value)) throw new GatewayError('INVALID_INPUT');
  if (Object.isFrozen(value)) return;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new GatewayError('INVALID_INPUT');
  }
  ancestors.add(value);
  for (const child of Object.values(value)) freezeInput(child, ancestors);
  ancestors.delete(value);
  Object.freeze(value);
}

export function gateway({ operations, permissions, profile, onChange, approvalMs = 30_000 }: {
  operations: readonly Executable[];
  permissions: Permissions;
  profile: { signal: AbortSignal };
  onChange?: () => void;
  approvalMs?: number;
}) {
  const entries = new Map<string, Executable>();
  for (const operation of operations) {
    if (operation.windowOnly) continue;
    const name = operation.name.replaceAll('.', '_');
    if (!/^[A-Za-z0-9_-]{1,48}$/.test(name) || entries.has(name)) {
      throw new Error('Invalid or duplicate tool name');
    }
    entries.set(name, { ...operation });
  }

  const lifecycle = new AbortController();
  const active = AbortSignal.any([profile.signal, lifecycle.signal]);
  let open: {
    approval: Approval;
    permission: string;
    deadline: number;
    finish(code?: Code): void;
  } | undefined;

  function notify() {
    try { onChange?.(); } catch { /* A window notification cannot affect the decision. */ }
  }

  function current() {
    if (open && performance.now() >= open.deadline) open.finish('APPROVAL_EXPIRED');
    if (open && !permissions.isGranted(open.permission)) open.finish('FORBIDDEN');
    return open;
  }

  function waitForApproval(approval: Approval, permission: string, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      function finish(code?: Code) {
        open = undefined;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        if (code) reject(new GatewayError(code));
        else resolve();
        notify();
      }
      const cancel = () => finish('CANCELLED');
      const timer = setTimeout(() => finish('APPROVAL_EXPIRED'), approvalMs);
      open = { approval, permission, deadline: performance.now() + approvalMs, finish };
      signal.addEventListener('abort', cancel, { once: true });
      notify();
    });
  }

  async function call(tool: string, input: unknown, caller: AbortSignal) {
    const operation = entries.get(tool);
    if (!operation) throw new GatewayError('UNKNOWN_TOOL');
    const signal = AbortSignal.any([active, caller]);
    const { permission, risk } = operation;
    function checkAccess() {
      if (signal.aborted) throw new GatewayError('CANCELLED');
      if (!permissions.isGranted(permission)) throw new GatewayError('FORBIDDEN');
    }

    checkAccess();
    const needsApproval = risk === 'write' || risk === 'external';
    if (needsApproval && current()) throw new GatewayError('APPROVAL_BUSY');
    let parsed: unknown;
    try {
      parsed = await operation.input.parseAsync(input);
      if (needsApproval) {
        parsed = structuredClone(parsed);
        freezeInput(parsed);
      }
    } catch {
      throw new GatewayError('INVALID_INPUT');
    }

    if (needsApproval) {
      if (current()) throw new GatewayError('APPROVAL_BUSY');
      checkAccess();
      const approval = Object.freeze({ id: randomUUID(), operation: operation.name, risk, input: parsed });
      await waitForApproval(approval, permission, signal);
    }
    checkAccess();

    let result: unknown;
    try {
      result = await operation.run(parsed, signal);
      operation.onSaved?.();
    } catch {
      throw new GatewayError(signal.aborted ? 'CANCELLED' : 'FAILED');
    }
    if (signal.aborted) throw new GatewayError('CANCELLED');
    try {
      result = await operation.output.parseAsync(result);
    } catch {
      throw new GatewayError(signal.aborted ? 'CANCELLED' : 'INVALID_OUTPUT');
    }
    if (signal.aborted) throw new GatewayError('CANCELLED');
    return result;
  }

  return {
    tools: () => active.aborted ? [] : [...entries]
      .filter(([, operation]) => permissions.isGranted(operation.permission))
      .map(([name, { input, risk }]) => ({ name, risk, inputSchema: z.toJSONSchema(input, { io: 'input' }) })),
    call,
    pending: () => current()?.approval,
    decide(id: string, approve: boolean) {
      const pending = current();
      if (!pending || pending.approval.id !== id) return false;
      pending.finish(approve ? undefined : 'APPROVAL_DENIED');
      return true;
    },
    setPermission(name: string, granted: boolean) {
      permissions.set(name, granted);
      if (!granted && open?.permission === name) open.finish('FORBIDDEN');
    },
    close: () => lifecycle.abort(),
  };
}
