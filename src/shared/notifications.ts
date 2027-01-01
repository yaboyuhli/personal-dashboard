import type { Database } from './database.ts';

type OpenItem = { id: string; title: string; due_at: string };
export type NotificationContribution = {
  list(database: Database): OpenItem[] | Promise<OpenItem[]>;
  operation: string;
  input(id: string): unknown;
};

export type DueItem = OpenItem & { moduleId: string; operation: string; input: unknown };
export type DueResults = { items: DueItem[]; count: number; next: string | null; incomplete: boolean };
