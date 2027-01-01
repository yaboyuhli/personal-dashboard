import type { Database } from './database.ts';

export const searchQueryLimit = 100;

export function literalSearch(query: string) {
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
}

type SearchItem = { id: string; title: string; excerpt: string };
export type SearchHit = SearchItem & { moduleId: string };
export type SearchResults = { hits: SearchHit[]; incomplete: boolean };
export type SearchContribution = (query: string, limit: number, database: Database) =>
  SearchItem[] | Promise<SearchItem[]>;
