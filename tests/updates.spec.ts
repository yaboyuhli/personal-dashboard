import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, _electron as electron } from '@playwright/test';

test('checks for updates on click, opens the release page, and notices daily updates at start', async ({}, testInfo) => {
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ tag_name: 'v99.0.0' }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dataDir = testInfo.outputPath('data');
  const launch = () => electron.launch({
    args: [`--user-data-dir=${dataDir}`, 'out/electron/main.mjs'],
    env: {
      ...process.env,
      DASHBOARD_UPDATE_ORIGIN: origin,
      DASHBOARD_CHATGPT_AUTH_ORIGIN: origin,
      DASHBOARD_CHATGPT_API_ORIGIN: origin,
    },
  });

  try {
    const app = await launch();
    try {
      await app.evaluate(({ shell }) => {
        const state = globalThis as { __opened?: string[] };
        state.__opened = [];
        shell.openExternal = async (url: string) => {
          state.__opened!.push(url);
        };
      });

      const page = await app.firstWindow();
      await page.getByLabel('Profile name').fill('Personal');
      await page.getByRole('button', { name: 'Create profile', exact: true }).click();
      await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();

      expect(requests).toBe(0);

      await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
      const about = page.getByRole('region', { name: 'About', exact: true });
      await about.getByRole('button', { name: 'Check for a new version', exact: true }).click();

      await expect(about.getByText('Version 99.0.0 is available.', { exact: true })).toBeVisible();
      expect(requests).toBe(1);

      await about.getByRole('button', { name: 'Open the download page', exact: true }).click();
      const opened = await app.evaluate(() => (globalThis as { __opened?: string[] }).__opened);
      expect(opened).toEqual(['https://github.com/yaboyuhli/personal-dashboard/releases/tag/v99.0.0']);

      const automatic = about.getByRole('checkbox', { name: 'Check once a day when the app opens', exact: true });
      await automatic.click();
      await expect(automatic).toBeChecked();
    } finally {
      await app.close();
    }

    const restarted = await launch();
    try {
      const page = await restarted.firstWindow();
      await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
      const notice = page.getByRole('navigation').getByRole('button', { name: 'Version 99.0.0 is available', exact: true });
      await expect(notice).toBeVisible();
      expect(requests).toBe(2);

      await notice.click();
      await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeFocused();
    } finally {
      await restarted.close();
    }
  } finally {
    server.close();
  }
});
