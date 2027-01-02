import { test, expect, _electron as electron } from '@playwright/test';

async function uncoveredTexts(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.workspace-backdrop');
    const frame = document.querySelector<HTMLElement>('.workspace-frame');
    const workspace = document.querySelector<HTMLElement>('.workspace');
    if (!canvas || !frame || !workspace) return ['missing workspace or backdrop canvas'];
    const canvasZ = Number(getComputedStyle(canvas).zIndex) || 0;
    const frameZ = Number(getComputedStyle(frame).zIndex) || 0;
    if (frameZ <= canvasZ) return ['workspace-frame is not above backdrop canvas'];

    function isOpaque(bg: string): boolean {
      const match = bg.match(/^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)$/);
      if (!match) return false;
      return match[1] === undefined || parseFloat(match[1]) === 1;
    }

    const uncovered: string[] = [];
    const walker = document.createTreeWalker(workspace, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || parseFloat(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;

      let cur: HTMLElement | null = el;
      let covered = false;
      while (cur && cur !== frame) {
        if (isOpaque(getComputedStyle(cur).backgroundColor)) {
          covered = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (!covered) uncovered.push(text.slice(0, 60));
    }
    return uncovered;
  });
}

test('with ember theme, every visible text sits on an opaque surface above the backdrop', async ({}, testInfo) => {
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  try {
    const page = await app.firstWindow();
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();

    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('region', { name: 'Themes' }).getByRole('button', { name: 'Ember' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-backdrop', 'true');
    await expect(page.locator('canvas.workspace-backdrop')).toBeVisible();

    expect(await uncoveredTexts(page)).toEqual([]);

    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('.home-bar')).toBeVisible();
    expect(await uncoveredTexts(page)).toEqual([]);

    await nav.getByRole('button', { name: 'Tasks', exact: true }).click();
    await expect(page.getByText('There are no tasks yet.')).toBeVisible();
    expect(await uncoveredTexts(page)).toEqual([]);

    await nav.getByRole('button', { name: 'Playground', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Playground' })).toBeVisible();
    expect(await uncoveredTexts(page)).toEqual([]);
  } finally {
    await app.close();
  }
});
