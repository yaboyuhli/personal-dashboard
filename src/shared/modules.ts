import { z } from 'zod';
import type { Database } from './database.ts';
import type { SourceInfo } from './sources.ts';
import { iconNames } from './icons.ts';

export const manifestSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9]*$/),
  navigation: z.number().int(),
  icon: z.enum(iconNames),
  permissions: z.record(z.string(), z.string().trim().min(1)),
  translations: z.object({
    en: z.record(z.string(), z.string().trim().min(1)),
  }).catchall(z.record(z.string(), z.string().trim().min(1))),
});

export const operationsSchema = z.array(z.strictObject({
  name: z.string(),
  input: z.instanceof(z.ZodType),
  output: z.instanceof(z.ZodType),
  permission: z.string(),
  risk: z.enum(['read', 'draft', 'write', 'external']),
  windowOnly: z.literal(true).optional(), // never offered to an assistant
}));

export type Operation = z.infer<typeof operationsSchema>[number];

export type OperationContext = { database: Database; signal: AbortSignal; sources: readonly SourceInfo[] };

export type Handlers<Operations extends readonly Operation[]> = {
  [Entry in Operations[number] as Entry['name']]:
    (input: z.output<Entry['input']>, context: OperationContext) =>
      z.input<Entry['output']> | Promise<z.input<Entry['output']>>;
};

export function register<
  const Operations extends readonly Operation[],
  Implementations extends Handlers<NoInfer<Operations>>,
>(
  moduleId: string,
  operations: Operations,
  handlers: Implementations & Record<Exclude<keyof Implementations, Operations[number]['name']>, never>,
) {
  const implementations: Record<string, (input: never, context: OperationContext) => unknown> = handlers;
  return operations.map(operation => ({
    ...operation,
    moduleId,
    run: (input: unknown, context: OperationContext) => implementations[operation.name](input as never, context),
  }));
}

export type RegisteredOperation = ReturnType<typeof register>[number];
