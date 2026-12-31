import { z } from 'zod';
import { operation, type CoreModule } from '../../module-types';
import { bookmark, bookmarks } from './contracts';
import manifest from './manifest';

const entries: z.infer<typeof bookmark>[] = [];

export default {
  manifest,
  operations: [
    operation(manifest, {
      name: 'bookmarks.add',
      description: 'Add a bookmark',
      permission: 'bookmarks.write',
      risk: 'write',
      input: bookmark,
      output: bookmark,
      run(input) {
        entries.push(input);
        return input;
      },
    }),
    operation(manifest, {
      name: 'bookmarks.list',
      description: 'List bookmarks',
      permission: 'bookmarks.read',
      risk: 'read',
      input: z.strictObject({}),
      output: bookmarks,
      run: () => entries,
    }),
  ],
  search: query => entries.filter(({ title, url }) =>
    [title, url].some(value => value.toLowerCase().includes(query))).map(({ title }) => title),
  briefing: () => entries.map(({ title }) => title),
  page: () => entries,
} satisfies CoreModule;
