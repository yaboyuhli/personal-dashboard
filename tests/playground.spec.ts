import { test, expect, _electron as electron } from '@playwright/test';
import { example } from '../src/modules/playground/guide.ts';
import { fakeChatGPT } from './chatgpt-fake.mjs';

test('the assistant builds and corrects a widget, and only the user puts it on Home', async ({}, testInfo) => {
  test.setTimeout(60_000);
  const broken = structuredClone(example) as unknown as { view: { parts: { state?: string }[] } };
  broken.view.parts[2].state = 'missing';
  const problems: string[] = [];
  let offered: string[] = [];
  const fake = await fakeChatGPT({
    onResponse({ input, tools, delta, complete }) {
      const list = (tools?.[0]?.tools ?? []).map(({ name, description = '' }) => ({ name, description }));
      offered = list.map(({ description }) => description.split(':')[0]);
      const use = (tool: string, id: string, args: unknown) => complete([{
        type: 'function_call', namespace: 'dashboard', call_id: id, arguments: JSON.stringify(args),
        name: list.find(({ description }) => description.startsWith(tool + ':'))!.name,
      }]);
      const outputs = input.filter((entry: { type?: string }) => entry.type === 'function_call_output');
      switch (outputs.length) {
        case 0: use('playground_format', 'call-format', {}); break;
        case 1: use('playground_draft', 'call-broken', { id: null, recipe: broken }); break;
        case 2:
          problems.push(...JSON.parse(String(outputs[1].output)).problems);
          use('playground_draft', 'call-fixed', { id: null, recipe: example });
          break;
        default: delta('Your widget is ready to try.'); complete();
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
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    const allowed = page.getByRole('checkbox', { name: 'Build widgets in the Playground' });
    await allowed.click();
    await expect(allowed).toBeChecked();
    await nav.getByRole('button', { name: 'Playground', exact: true }).click();
    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await panel.getByRole('button', { name: 'Connect ChatGPT' }).click();
    const message = panel.getByLabel('Message');
    await message.fill('Build me a water tracker');
    await message.press('Enter');
    await expect(panel.getByText('Your widget is ready to try.').first()).toBeVisible();

    expect(problems).toEqual(['There is no state "missing"']);
    expect(offered).not.toContain('playground_add_to_home');
    expect(offered).not.toContain('playground_entries');
    const preview = page.getByRole('main').getByRole('region', { name: 'Water today', exact: true });
    await preview.getByRole('button', { name: 'Drink one glass' }).click();
    await expect(preview.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '4');

    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Next tasks' })).toBeVisible();
    const widget = page.getByRole('main').getByRole('region', { name: 'Water today', exact: true });
    await expect(widget).toHaveCount(0);
    await nav.getByRole('button', { name: 'Playground', exact: true }).click();
    await page.getByRole('button', { name: 'Add to dashboard', exact: true }).click();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    // The sample data stays in the Playground.
    await expect(widget.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    await widget.getByRole('button', { name: 'Drink one glass' }).click();
    await expect(widget.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  } finally {
    await app.close();
    fake.close();
  }
});
