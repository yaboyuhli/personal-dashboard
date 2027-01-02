import { test, expect, _electron as electron } from '@playwright/test';
import { fakeChatGPT } from './chatgpt-fake.mjs';

test('connects chat, approves a tool change, stops a reply and starts a new conversation', async ({}, testInfo) => {
  test.setTimeout(60_000);
  const fake = await fakeChatGPT({
    onResponse({ input, tools, delta, complete }) {
      const outputs = input.filter((entry: { type?: string }) => entry.type === 'function_call_output');
      if (outputs.length) {
        delta('Task added.');
        complete();
        return;
      }
      const offered = tools?.[0]?.tools ?? [];
      const addTool = offered.find((tool: { description?: string }) => /add task/i.test(tool.description ?? '')) ?? offered[0];
      delta('Adding your task. ');
      complete([{
        type: 'function_call',
        namespace: 'dashboard',
        name: addTool.name,
        call_id: 'call-add-task',
        arguments: JSON.stringify({ title: 'Buy milk' }),
      }]);
    },
  });

  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
    env: {
      ...process.env,
      DASHBOARD_CHATGPT_AUTH_ORIGIN: fake.origin,
      DASHBOARD_CHATGPT_API_ORIGIN: fake.origin,
    },
  });

  try {
    await app.evaluate(({ shell }, origin) => {
      shell.openExternal = async (address: string) => {
        if (new URL(address).origin !== origin) throw new Error('Only the stand-in service may be opened');
        const response = await fetch(address, { redirect: 'error' });
        if (response.status !== 200) throw new Error(`Unexpected status ${response.status}`);
      };
    }, fake.origin);

    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();

    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await expect(panel).toBeVisible();

    const connect = panel.getByRole('button', { name: 'Connect ChatGPT' });
    await expect(connect).toBeFocused();
    await connect.click();

    const message = panel.getByLabel('Message');
    await expect(message).toBeVisible();
    await expect(message).toBeFocused();

    const noPermissions = panel.getByText('The assistant cannot see or change anything yet.');
    await expect(noPermissions).toBeVisible();
    await panel.getByRole('button', { name: 'Open Settings', exact: true }).click();
    const changeTasks = page.getByRole('checkbox', { name: 'Change tasks' });
    await changeTasks.click();
    await expect(changeTasks).toBeChecked();
    await expect(noPermissions).toHaveCount(0);

    const homeButton = nav.getByRole('button', { name: 'Home', exact: true });
    await homeButton.click();
    await expect(message).not.toBeFocused();

    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await page.getByRole('region', { name: 'Next tasks' }).getByLabel('Task title').focus();
    await page.keyboard.press('Control+j');
    await expect(message).toBeFocused();

    await message.fill('Add a task to buy milk');
    await panel.getByRole('button', { name: 'Send', exact: true }).click();

    const approval = page.getByRole('dialog', { name: 'Approval required' });
    await expect(approval).toBeVisible();
    await approval.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(approval).toHaveCount(0);

    const conversation = panel.getByRole('list', { name: 'Conversation' });
    await expect(conversation.getByText('Adding your task. Task added.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Next tasks' }).getByRole('checkbox', { name: 'Buy milk' })).toBeVisible();

    const held = fake.holdReply();
    await message.fill('Start a slow reply');
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
    await held;

    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    fake.finishHeld();
    await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeVisible();

    await panel.getByRole('button', { name: 'New conversation', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Start a new conversation?' });
    await confirm.getByRole('button', { name: 'Start new', exact: true }).click();
    await expect(confirm).toHaveCount(0);
    await expect(conversation).toHaveCount(0);
    await expect(message).toBeFocused();
  } finally {
    await app.close();
    fake.close();
  }
  expect(fake.errors).toEqual([]);
});
