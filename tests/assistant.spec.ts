import { test, expect, _electron as electron } from '@playwright/test';
import { fakeChatGPT } from './chatgpt-fake.mjs';

test('assistant settings, daily briefing, and prompt starters work across reloads', async ({}, testInfo) => {
  test.setTimeout(60_000);
  let seenInstructions = '';
  let seenMessage = '';
  let seenMessages = 0;
  const fake = await fakeChatGPT({
    onResponse({ instructions, input, tools, delta, complete }) {
      seenInstructions = instructions;
      const list = (tools?.[0]?.tools ?? []).map(({ name, description = '' }) => ({ name, description }));
      const use = (tool: string, id: string, args: unknown) => complete([{
        type: 'function_call', namespace: 'dashboard', call_id: id, arguments: JSON.stringify(args),
        name: list.find(({ description }) => description.startsWith(tool + ':'))!.name,
      }]);
      const lastUser = input.findLastIndex(entry => 'role' in entry && entry.role === 'user');
      if (lastUser >= 0 && typeof input[lastUser].content === 'string') {
        seenMessage = input[lastUser].content;
      }
      const outputs = input.slice(lastUser + 1).filter(entry => entry.type === 'function_call_output');
      if (!list.length) {
        seenMessages = input.length;
        delta('Hello.');
        complete();
      } else if (outputs.length === 0) {
        use('tasks_list', 'call-tasks', {});
      } else {
        delta('Nothing is overdue today.');
        complete();
      }
    },
  });
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
    env: { ...process.env, DASHBOARD_CHATGPT_AUTH_ORIGIN: fake.origin, DASHBOARD_CHATGPT_API_ORIGIN: fake.origin },
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10_000);
    await app.evaluate(({ shell, BrowserWindow }, origin) => {
      BrowserWindow.getAllWindows()[0].setSize(1400, 900);
      shell.openExternal = async (address: string) => {
        if (new URL(address).origin !== origin) throw new Error('Only the stand-in service may be opened');
        await fetch(address, { redirect: 'error' });
      };
    }, fake.origin);

    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile', exact: true }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();

    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();

    const assistantRegion = page.getByRole('region', { name: 'Assistant', exact: true });
    await assistantRegion.getByLabel('Name', { exact: true }).fill('Jarvis');
    await assistantRegion.getByRole('combobox', { name: 'Style', exact: true }).selectOption({ label: 'Brief: Short answers' });
    await assistantRegion.getByRole('textbox', { name: 'Your wishes', exact: true }).fill('Use metric units.');
    await assistantRegion.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(assistantRegion.getByText('Saved', { exact: true })).toBeVisible();

    // Closing the theme editor does not make other unsaved text count as saved.
    await assistantRegion.getByRole('textbox', { name: 'Your wishes', exact: true }).fill('Half a wish');
    const themes = page.getByRole('region', { name: 'Themes', exact: true });
    await themes.getByRole('button', { name: 'Create a copy', exact: true }).click();
    await themes.getByRole('button', { name: 'Cancel', exact: true }).click();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Stay', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await assistantRegion.getByRole('textbox', { name: 'Your wishes', exact: true }).fill('Use metric units.');

    const readTasks = page.getByRole('checkbox', { name: 'Read tasks', exact: true });
    await readTasks.click();
    await expect(readTasks).toBeChecked();

    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Jarvis', exact: true });
    await expect(panel.getByRole('heading', { name: 'Jarvis', exact: true })).toBeVisible();

    await panel.getByRole('button', { name: 'Connect ChatGPT', exact: true }).click();
    await panel.getByRole('button', { name: 'Brief me on today', exact: true }).click();
    await expect(panel.getByText('Nothing is overdue today.').first()).toBeVisible();

    expect(seenMessage).toBe(
      'Brief me on today: what is overdue, what is due today and tomorrow, and what I should start with. Keep it short.',
    );
    expect(seenInstructions).toContain('Jarvis');
    expect(seenInstructions).toContain('Use metric units.');
    await expect(panel.locator('.chat-message[data-role="assistant"] .chat-role')).toHaveText('Jarvis');

    await expect(panel.getByRole('textbox', { name: 'Message', exact: true })).toBeFocused();

    // A withdrawn permission clears the conversation, on screen and for the service.
    await readTasks.click();
    await expect(panel.getByText('Nothing is overdue today.')).toHaveCount(0);
    await expect(panel.getByText('A new conversation was started. The assistant no longer has what it read before.', { exact: true })).toBeVisible();
    await panel.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello');
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(panel.locator('.chat-message')).toHaveCount(2);
    await expect.poll(() => seenMessages).toBe(1);

    await page.reload();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Jarvis', exact: true })).toBeVisible();

    await panel.getByRole('button', { name: 'Build a widget', exact: true }).click();
    await expect(panel.getByLabel('Message', { exact: true })).toHaveValue('Build me a widget that ');
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close();
    fake.close();
  }
});
