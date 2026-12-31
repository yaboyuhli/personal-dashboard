import { z } from 'zod';

export const bookmark = z.strictObject({
  title: z.string().min(1).max(200).refine(title => title.trim().length > 0),
  url: z.url({ protocol: /^https?$/ }).max(2048),
});
export const bookmarks = z.array(bookmark);
