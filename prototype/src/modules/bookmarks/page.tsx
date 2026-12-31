import { bookmarks } from './contracts';

export function Page({ data }: { data: unknown }) {
  const entries = bookmarks.parse(data ?? []);
  return <ul>{entries.map(({ title, url }, index) =>
    <li key={index}>{title} ({url})</li>)}</ul>;
}
