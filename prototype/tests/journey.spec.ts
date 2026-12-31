import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { _electron, expect, test } from '@playwright/test';

const run = promisify(execFile);

test('AI bookmark permissions and single-use approval', async ({}, testInfo) => {
  const app = await _electron.launch({ args: [`--user-data-dir=${testInfo.outputPath('profile')}`, '.'] });
  try {
    const page = await app.firstWindow();
    const session = await app.evaluate(() => ({
      DASHBOARD_PIPE: process.env.DASHBOARD_PIPE,
      DASHBOARD_SESSION_KEY: process.env.DASHBOARD_SESSION_KEY,
    }));
    const simulate = async (args: string[] = [], key = session.DASHBOARD_SESSION_KEY) => {
      const { stdout } = await run(process.execPath, ['dist/simulate.mjs', ...args], {
        env: { ...process.env, ...session, DASHBOARD_SESSION_KEY: key },
        timeout: 36_000,
      });
      return JSON.parse(stdout);
    };

    const listed = await simulate(['--list']);
    expect(listed.tools.map((tool: { name: string }) => tool.name)).toEqual(['bookmarks.add', 'bookmarks.list']);
    await expect(page.getByRole('button', { name: 'Notes' })).toBeVisible();
    expect(await simulate()).toMatchObject({
      isError: true, content: [{ text: 'Permission denied' }],
    });

    const permission = page.getByRole('checkbox', { name: 'bookmarks.write' });
    await permission.click();
    await expect(permission).toBeChecked(); // changes only after the core confirms
    const prompt = page.getByRole('region', { name: 'Approval' });
    const bookmarks = page.getByRole('region', { name: 'Bookmarks' });
    const refused = simulate();
    await expect(prompt).toContainText('"title": "Prototype bookmark"');
    await expect(prompt).toContainText('"url": "https://example.com/"');
    await expect(bookmarks.getByRole('listitem')).toHaveCount(0);
    expect(await simulate()).toMatchObject({ isError: true, content: [{ text: 'Another approval is waiting' }] });
    await prompt.getByRole('button', { name: 'Refuse' }).click();
    await expect(prompt).toHaveCount(0);
    expect(await refused).toMatchObject({ isError: true, content: [{ text: 'Approval refused or expired' }] });
    await expect(bookmarks.getByRole('listitem')).toHaveCount(0);

    const accepted = simulate();
    await expect(prompt).toBeVisible();
    const approvalId = await page.evaluate(async () => (await window.dashboard.snapshot()).approvals[0].id);
    await prompt.getByRole('button', { name: 'Approve' }).click();
    expect(await accepted).toMatchObject({ content: [{ text: JSON.stringify({
      title: 'Prototype bookmark', url: 'https://example.com/',
    }) }] });
    await expect(bookmarks.getByRole('listitem')).toHaveText(['Prototype bookmark (https://example.com/)']);
    await page.getByRole('textbox', { name: 'Search' }).fill('bookmark');
    await expect(page.getByRole('region', { name: 'Search results' }).getByRole('listitem'))
      .toHaveText(['Prototype bookmark']);
    await expect(page.getByRole('region', { name: 'Briefing' }).getByRole('listitem'))
      .toHaveText(['Prototype bookmark']);

    expect(await page.evaluate(id => window.dashboard.decide(id, true), approvalId)).toBe(false);
    await expect(bookmarks.getByRole('listitem')).toHaveCount(1);
    expect(await simulate([], '0'.repeat(64))).toMatchObject({
      isError: true, content: [{ text: 'Unauthorized session' }],
    });
  } finally {
    await app.close();
  }
});

