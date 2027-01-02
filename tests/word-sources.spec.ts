import { test, expect, _electron as electron } from '@playwright/test';
import { zenQuotes } from '../src/shared/word-sources.ts';
import { fakeChatGPT } from './chatgpt-fake.mjs';

test('approve an assistant source draft, add a ready choice, and see them on the welcome', async ({}, testInfo) => {
  const connection = { ...zenQuotes, address: 'https://words.example.org/today' };
  const fake = await fakeChatGPT({
    onResponse({ input, tools, complete }) {
      if (input.some((entry: { type?: string }) => entry.type === 'function_call_output')) {
        complete();
        return;
      }
      const tool = tools?.[0]?.tools?.find(({ description }) => description?.startsWith('words_draft:'));
      complete([{ type: 'function_call', namespace: 'dashboard', call_id: 'words',
        name: tool!.name, arguments: JSON.stringify({ connection }) }]);
    },
  });
  const launch = () => electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
    env: { ...process.env, DASHBOARD_CHATGPT_AUTH_ORIGIN: fake.origin, DASHBOARD_CHATGPT_API_ORIGIN: fake.origin },
  });
  let app = await launch();
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ shell }, origin) => {
      shell.openExternal = async address => {
        if (new URL(address).origin !== origin) throw new Error('Unexpected sign-in service.');
        await fetch(address, { redirect: 'error' });
      };
    }, fake.origin);
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard' }).click();
    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    const allowed = page.getByRole('checkbox', { name: 'Set up words of the day' });
    await allowed.click();
    await expect(allowed).toBeChecked();

    // Add one ready choice by hand and choose Arabic
    await page.getByRole('button', { name: 'Add a source' }).click();
    const picker = page.getByRole('dialog', { name: 'Where should your words come from?' });
    await picker.getByRole('button', { name: /Sayings of Imam Ali/ }).click();
    const choice = page.getByRole('dialog', { name: 'Sayings of Imam Ali' });
    await expect(choice.getByText('Patience is of two kinds')).toBeVisible();
    await choice.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'Arabic' }).click();
    await expect(choice.getByText('الصبر صبران')).toBeVisible();
    await expect(choice.getByText('Patience is of two kinds')).toBeHidden();
    await choice.getByRole('button', { name: 'Use this' }).click();
    await expect(choice).toBeHidden();

    // Approve an assistant source draft
    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await panel.getByRole('button', { name: 'Connect ChatGPT' }).click();
    const message = panel.getByLabel('Message');
    await message.fill('Set up a daily quote.');
    await message.press('Enter');
    const approval = page.getByRole('dialog').filter({ hasText: connection.address });
    await approval.getByRole('button', { name: 'Approve' }).click();
    const preview = page.getByRole('dialog', { name: 'Quote of the day' });
    await expect(preview.getByText('A text from the test service.')).toBeVisible();
    await preview.getByRole('button', { name: 'Use this' }).click();
    await expect(preview).toBeHidden();

    await app.close();
    app = await launch();
    const reopened = await app.firstWindow();
    const profile = reopened.getByRole('button', { name: 'Personal', exact: true });
    if (await profile.isVisible()) await profile.click();
    const first = reopened.getByText('A text from the test service.');
    const arabic = reopened.getByText('الصبر صبران');
    await expect(first.or(arabic)).toBeVisible();
    if (await first.isVisible()) {
      await reopened.getByRole('button', { name: 'Next words' }).click();
      await expect(arabic).toBeVisible();
      await expect(reopened.getByText('Patience is of two kinds')).toBeHidden();
    } else {
      await expect(reopened.getByText('Patience is of two kinds')).toBeHidden();
      await reopened.getByRole('button', { name: 'Next words' }).click();
      await expect(first).toBeVisible();
    }

    // Open Settings, switch Sayings of Imam Ali to Both, and see both in the preview
    await reopened.getByRole('button', { name: 'Click anywhere to open your dashboard' }).click();
    await reopened.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
    const row = reopened.locator('.welcome-list-block').filter({ hasText: 'Sayings of Imam Ali' });
    await row.getByRole('button', { name: 'Edit' }).click();
    await row.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'Both' }).click();
    const settingsPreview = reopened.getByRole('complementary', { name: 'Welcome preview' });
    await expect(settingsPreview.getByText('الصبر صبران')).toBeVisible();
    await expect(settingsPreview.getByText('Patience is of two kinds')).toBeVisible();
    await expect(settingsPreview.getByText('Narration of the day')).toBeVisible();
  } finally {
    await app.close();
    fake.close();
  }
});
