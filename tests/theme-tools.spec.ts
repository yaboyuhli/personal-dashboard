import { test, expect, _electron as electron } from '@playwright/test';
import { backdropPresets } from '../src/shared/backdrop.ts';
import { builtInThemes, type Theme } from '../src/shared/themes.ts';
import { fakeChatGPT } from './chatgpt-fake.mjs';

const blueFire: Theme = {
  version: 1,
  name: 'Blue Fire',
  light: { background: '#f2f7fc', card: '#ffffff', text: '#102136', accent: '#1456a8', glow: '#3b82f6' },
  dark: { background: '#0b1220', card: '#131d33', text: '#eef4ff', accent: '#7ab8ff', glow: '#3b82f6' },
  headingFont: 'elegant',
  textFont: 'clean',
  radius: 12,
  glow: 14,
  backdrop: {
    ...backdropPresets.fire,
    layers: backdropPresets.fire.layers.map(layer =>
      layer.shape === 'flame' ? { ...layer, colors: ['#e0f2fe', '#38bdf8', '#1d4ed8'] } : layer),
  },
};

const unreadable: Theme = {
  ...blueFire,
  light: { ...blueFire.light, text: blueFire.light.background },
};

const meadow: Theme = {
  ...builtInThemes.find(({ id }) => id === 'forest')!.theme,
  name: 'Meadow',
};

test('the assistant drafts a theme, fixes readability, and only the user keeps or discards it', async ({}, testInfo) => {
  test.setTimeout(60_000);
  const problems: string[] = [];
  let secondDraft = false;
  const fake = await fakeChatGPT({
    onResponse({ input, tools, delta, complete }) {
      const list = (tools?.[0]?.tools ?? []).map(({ name, description = '' }) => ({ name, description }));
      const use = (tool: string, id: string, args: unknown) => complete([{
        type: 'function_call', namespace: 'dashboard', call_id: id, arguments: JSON.stringify(args),
        name: list.find(({ description }) => description.startsWith(tool + ':'))!.name,
      }]);
      const lastUser = input.findLastIndex(entry => 'role' in entry && entry.role === 'user');
      const outputs = input.slice(lastUser + 1).filter(entry => entry.type === 'function_call_output');
      if (!secondDraft) {
        switch (outputs.length) {
          case 0: use('themes_format', 'call-format', {}); break;
          case 1: use('themes_draft', 'call-unreadable', { theme: unreadable }); break;
          case 2:
            problems.push(...JSON.parse(String(outputs[1].output)).problems);
            use('themes_draft', 'call-blue-fire', { theme: blueFire });
            break;
          default:
            secondDraft = true;
            delta('Your blue fire theme is ready to try.');
            complete();
        }
      } else {
        switch (outputs.length) {
          case 0: use('themes_draft', 'call-meadow', { theme: meadow }); break;
          default:
            delta('Here is Meadow to try.');
            complete();
        }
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
    const allowed = page.getByRole('checkbox', { name: 'Read your themes and design new ones for you to try', exact: true });
    await allowed.click();
    await expect(allowed).toBeChecked();

    const initialAccent = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());

    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant', exact: true });
    await panel.getByRole('button', { name: 'Connect ChatGPT', exact: true }).click();
    const message = panel.getByLabel('Message', { exact: true });
    await message.fill('Design a blue fire theme');
    await message.press('Enter');
    await expect(panel.getByText('Your blue fire theme is ready to try.').first()).toBeVisible();

    expect(problems.length).toBeGreaterThan(0);

    const bar = page.getByRole('region', { name: 'Theme draft', exact: true });
    await expect(bar.getByText('Trying: Blue Fire', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).not.toBe(initialAccent);
    const blueFireAccent = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
    await expect(page.locator('canvas.workspace-backdrop')).toBeVisible();
    await expect.poll(() => page.locator('canvas.workspace-backdrop').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, Math.round(canvas.height * 0.85), canvas.width, 1);
      let red = 0, blue = 0;
      for (let index = 0; index < data.length; index += 4) { red += data[index]; blue += data[index + 2]; }
      return blue > red * 1.2;
    })).toBe(true);

    const themesRegion = page.getByRole('region', { name: 'Themes', exact: true });
    await expect(themesRegion.getByRole('button', { name: 'Blue Fire', exact: true })).toHaveCount(0);

    await page.reload();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await expect(bar.getByText('Trying: Blue Fire', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe(blueFireAccent);
    await expect(page.locator('canvas.workspace-backdrop')).toBeVisible();

    await bar.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(bar).toHaveCount(0);

    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    const keptButton = themesRegion.getByRole('button', { name: 'Blue Fire', exact: true });
    await expect(keptButton).toBeVisible();
    await expect(keptButton).toHaveAttribute('aria-pressed', 'true');

    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    await message.fill('Try a meadow theme');
    await message.press('Enter');
    await expect(panel.getByText('Here is Meadow to try.').first()).toBeVisible();

    await expect(bar.getByText('Trying: Meadow', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).not.toBe(blueFireAccent);

    await bar.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(bar).toHaveCount(0);
    await expect.poll(() => page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe(blueFireAccent);
    await expect(page.locator('canvas.workspace-backdrop')).toBeVisible();
    await expect(keptButton).toHaveAttribute('aria-pressed', 'true');
    await expect(themesRegion.getByRole('button', { name: 'Meadow', exact: true })).toHaveCount(0);
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close();
    fake.close();
  }
});
