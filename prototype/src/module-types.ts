import type { ComponentType } from 'react';
import type { z } from 'zod';

export interface Manifest {
  id: string;
  title: string;
  permissions: readonly string[];
}

export interface Operation {
  name: string;
  description: string;
  permission: string;
  risk: 'read' | 'draft' | 'write' | 'external';
  input: z.ZodType;
  output: z.ZodType;
  run(input: unknown): unknown;
}

export function operation<const Permission extends string, Input, Output>(
  manifest: { permissions: readonly Permission[] },
  spec: Omit<Operation, 'permission' | 'run' | 'input' | 'output'> & {
    permission: NoInfer<Permission>;
    input: z.ZodType<Input>;
    output: z.ZodType<Output>;
    run(input: Input): Output;
  },
): Operation {
  if (!manifest.permissions.includes(spec.permission)) throw new Error('Undeclared permission');
  return { ...spec, run: input => spec.output.parse(spec.run(spec.input.parse(input))) };
}

export interface CoreModule {
  manifest: Manifest;
  operations?: Operation[];
  search?(query: string): string[];
  briefing?(): string[];
  page?(): unknown;
}

export interface UiModule {
  manifest: Manifest;
  Page: ComponentType<{ data: unknown }>;
}
