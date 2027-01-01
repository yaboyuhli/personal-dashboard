import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { _electron, expect, test } from '@playwright/test';

import { pipeSessions } from '../src/ai/pipe-sessions';
import { fakeChatGPT } from './chatgpt-fake';

const run = promisify(execFile);

test('AI bookmark permissions and single-use approval', async ({}, testInfo) => {
  const fake = await fakeChatGPT();
  let app: Awaited<ReturnType<typeof _electron.launch>> | undefined;
  try {
    const launched = app = await _electron.launch({
      args: [`--user-data-dir=${testInfo.outputPath('profile')}`, '.'],
      env: { ...process.env, DASHBOARD_CHATGPT_AUTH_ORIGIN: fake.origin, DASHBOARD_CHATGPT_API_ORIGIN: fake.origin },
    });
    const output: string[] = [];
    launched.process().stdout?.on('data', chunk => output.push(String(chunk)));
    launched.process().stderr?.on('data', chunk => output.push(String(chunk)));
    await launched.evaluate(({ shell }) => {
      shell.openExternal = async url => { await fetch(url); };
    });
    const page = await launched.firstWindow();
    page.on('console', message => output.push(message.text()));
    page.on('pageerror', error => output.push(error.message));
    const session = await launched.evaluate(() => ({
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
    expect(listed.tools.map((tool: { name: string }) => tool.name)).toEqual(['bookmarks_add', 'bookmarks_list']);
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
    const sessions = pipeSessions();
    const finishedRun = sessions.open();
    expect(sessions.authorize(finishedRun.key).aborted).toBe(false);
    finishedRun.close();
    expect(() => sessions.authorize(finishedRun.key)).toThrow('Unauthorized session');
    const chat = page.getByRole('region', { name: 'ChatGPT' });
    const signIn = chat.getByRole('button', { name: 'Continue with ChatGPT' });
    await signIn.click();
    await expect(chat.getByRole('status')).toContainText('state did not match');
    expect(fake.exchanges()).toBe(0);
    await signIn.click();
    await expect(chat.getByText('Signed in as tester@example.com')).toBeVisible();
    await chat.getByRole('textbox', { name: 'Message' }).fill('Add a ChatGPT bookmark');
    await chat.getByRole('button', { name: 'Send' }).click();
    await expect(chat.getByLabel('ChatGPT reply')).toContainText('Waiting for approval.');
    await expect(prompt).toContainText('ChatGPT bookmark');
    await expect(bookmarks.getByRole('listitem')).toHaveCount(1);
    await prompt.getByRole('button', { name: 'Approve' }).click();
    await expect(chat.getByLabel('ChatGPT reply')).toContainText('Bookmark added.');
    await expect(chat.getByRole('button', { name: 'Cancel' })).toBeDisabled(); // the reply has ended
    await expect(bookmarks.getByRole('listitem')).toHaveCount(2);
    const visible = await page.evaluate(async () => JSON.stringify({
      status: await window.dashboard.chatStatus(), snapshot: await window.dashboard.snapshot(),
      html: document.documentElement.outerHTML, bridge: Object.keys(window.dashboard),
    }));
    for (const secret of fake.secrets()) {
      expect(secret.length).toBeGreaterThan(0);
      expect(visible.includes(secret)).toBe(false);
      expect(output.join('').includes(secret)).toBe(false);
    }
  } finally {
    try { await app?.close(); }
    finally { fake.close(); }
  }
});
