import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import type { UpdateStatus } from '../shared/updates.ts';

const repository = 'yaboyuhli/personal-dashboard';
const day = 24 * 60 * 60 * 1000;
const versionPattern = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;
const stored = z.strictObject({ automatic: z.boolean(), last: z.number() });
const release = z.object({ tag_name: z.string().regex(versionPattern) });

export function newerVersion(candidate: string, current: string) {
  const [next, now] = [candidate, current].map(version => versionPattern.exec(version)?.slice(1).map(Number));
  if (!next || !now) return false;
  const index = next.findIndex((part, place) => part !== now[place]);
  return index >= 0 && next[index] > now[index];
}

// Asks GitHub for the newest release. Nothing about the user or the computer is sent, nothing is downloaded,
// and by itself it only happens once a day and only after the user turned that on.
export function updates({ file, version, origin, open, now = Date.now }: {
  file: string;
  version: string;
  origin: string;
  open: (url: string) => Promise<void>;
  now?: () => number;
}) {
  let available: string | null = null;
  let page = ''; // the release's own tag, with or without the v
  let checked = false;
  let running: Promise<boolean> | undefined;
  let settings = { automatic: false, last: 0 };
  try {
    settings = stored.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    // Missing or unreadable settings: no automatic checks.
  }

  function save(next: typeof settings) {
    writeFileSync(file + '.tmp', JSON.stringify(next), { flush: true });
    renameSync(file + '.tmp', file);
    settings = next;
  }

  async function ask() {
    const response = await fetch(`${origin}/repos/${repository}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Personal-Dashboard' },
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) { // no release yet
      await response.body?.cancel();
      available = null;
    } else {
      if (!response.ok) throw new Error('Update check failed');
      const tag = release.parse(await response.json()).tag_name;
      available = newerVersion(tag, version) ? tag.replace(/^v/, '') : null;
      page = tag;
    }
    checked = true;
    return true;
  }

  const status = (): UpdateStatus => ({ version, automatic: settings.automatic, available, checked });
  const check = () => running ??= ask().catch(() => false).finally(() => { running = undefined; });

  return {
    status,
    // null: GitHub could not be reached
    async check() {
      return await check() ? status() : null;
    },
    async checkIfDue() {
      const since = now() - settings.last;
      if (!settings.automatic || (since >= 0 && since < day)) return status();
      try {
        save({ ...settings, last: now() });
      } catch {
        return status(); // without a saved time it would ask at every start
      }
      if (!await check()) {
        try {
          save({ ...settings, last: 0 }); // offline: try again at the next start
        } catch {
          // Then it waits a day.
        }
      }
      return status();
    },
    setAutomatic(automatic: boolean) {
      save({ ...settings, automatic });
      return status();
    },
    openPage: () => open(`https://github.com/${repository}/releases${available ? '/tag/' + page : ''}`),
  };
}
