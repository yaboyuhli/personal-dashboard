// Starts the packaged app three times, then adds one bookmark through its own tool helper.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { _electron } from '@playwright/test';

const mac = process.platform === 'darwin';
const folder = (await readdir('out')).find(name => name.includes(process.platform));
const base = resolve('out', folder, mac ? 'Dashboard Prototype.app/Contents' : '.');
const executablePath = join(base, mac ? 'MacOS/Dashboard Prototype' : 'Dashboard Prototype.exe');
const helper = join(base, mac ? 'Resources' : 'resources', 'app.asar', 'dist', 'tool-helper.mjs');
const profile = await mkdtemp(join(tmpdir(), 'dashboard-check-'));
try {
  for (let round = 1; round <= 3; round++) {
    const started = performance.now();
    const app = await _electron.launch({ executablePath, args: ['--user-data-dir=' + profile] });
    try {
      const page = await app.firstWindow();
      await page.getByRole('button', { name: 'Notes' }).waitFor();
      const seconds = (performance.now() - started) / 1000;
      await wait(8000); // let it become idle
      const memory = await app.evaluate(({ app }) => app.getAppMetrics().map(item =>
        ({ type: item.type, working: item.memory.workingSetSize / 1024, private: (item.memory.privateBytes ?? 0) / 1024 })));
      const sum = key => Math.round(memory.reduce((total, item) => total + item[key], 0));
      console.log(`start ${round}: usable after ${seconds.toFixed(2)} s; idle ${sum('working')} MB working set, ${sum('private')} MB private, ${memory.length} processes`);
      if (round < 3) continue;

      assert(await app.evaluate(({ app }) => app.isPackaged));
      const session = await app.evaluate(() => ({
        DASHBOARD_PIPE: process.env.DASHBOARD_PIPE, DASHBOARD_SESSION_KEY: process.env.DASHBOARD_SESSION_KEY,
      }));
      await page.getByRole('checkbox', { name: 'bookmarks.write' }).click();
      const client = new Client({ name: 'packaged-check', version: '0.0.0' });
      await client.connect(new StdioClientTransport({
        command: executablePath, args: [helper], env: { ...session, ELECTRON_RUN_AS_NODE: '1' },
      }));
      try {
        const call = client.callTool({ name: 'bookmarks_add', arguments: { title: 'Packaged', url: 'https://example.com/' } });
        await page.getByRole('region', { name: 'Approval' }).getByRole('button', { name: 'Approve' }).click();
        assert(!(await call).isError);
        await page.getByRole('region', { name: 'Bookmarks' }).getByText('Packaged').waitFor();
        console.log('packaged tool helper: bookmark added after approval');
      } finally { await client.close(); }
    } finally { await app.close(); }
  }
} finally { await rm(profile, { recursive: true, force: true, maxRetries: 5 }); }
