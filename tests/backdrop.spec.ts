import { test, expect, _electron as electron } from '@playwright/test';

test('previews see-through while dragging and remembers it on release', async ({}, testInfo) => {
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    const openDashboard = () => page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await openDashboard();

    const nav = page.getByRole('navigation');
    const openSettings = () => nav.getByRole('button', { name: 'Settings', exact: true }).click();
    const slider = page.getByRole('slider', { name: 'See-through' });
    const alpha = () => nav.evaluate(element => {
      const parsed = new OffscreenCanvas(1, 1).getContext('2d')!;
      parsed.fillStyle = getComputedStyle(element).backgroundColor;
      parsed.fillRect(0, 0, 1, 1);
      return parsed.getImageData(0, 0, 1, 1).data[3] / 255;
    });
    const savedStrength = () => page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) return undefined;
      const stored = await window.dashboard.readPreferences(profiles.value.active.token);
      return stored.ok ? (stored.value.seeThrough ?? 0) : undefined;
    });

    await openSettings();
    await page.getByRole('region', { name: 'Themes' }).getByRole('button', { name: 'Ember' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-backdrop', 'true');
    await expect.poll(alpha).toBe(1);
    await slider.scrollIntoViewIfNeeded();
    const track = (await slider.boundingBox())!;
    await page.mouse.move(track.x + 8, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.75, track.y + track.height / 2);
    // The system setting decides first, and test machines differ in it.
    const cdp = await page.context().newCDPSession(page);
    const transparency = (value: string) => cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value }],
    });
    const off = page.getByText('Transparency is turned off in your system settings');
    await transparency('reduce');
    await expect.poll(alpha).toBe(1);
    await expect(off).toBeVisible();
    await transparency('no-preference');
    await expect(off).toBeHidden();
    await expect.poll(alpha).toBeLessThan(1);
    expect(await savedStrength()).toBe(0);
    await page.mouse.up();
    const selected = await slider.inputValue();
    await expect.poll(savedStrength).toBe(Number(selected));

    await page.reload();
    await openDashboard();
    await expect.poll(alpha).toBeLessThan(1);
    await openSettings();
    await expect(slider).toHaveValue(selected);
    await expect(page.getByRole('checkbox', { name: 'Sidebar' })).toBeChecked();
    await nav.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await expect.poll(() => panel.evaluate(element => getComputedStyle(element, '::after').backdropFilter)).toBe('blur(16px)');
    const resize = panel.getByRole('separator', { name: 'Resize assistant panel' });
    const width = Number(await resize.getAttribute('aria-valuenow'));
    await resize.press('ArrowLeft');
    await expect.poll(async () => Number(await resize.getAttribute('aria-valuenow'))).toBeGreaterThan(width);
    const heading = panel.getByRole('heading', { name: 'Assistant' });
    await heading.dblclick();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString().trim())).toBe('Assistant');
    await panel.getByRole('button', { name: 'Make large', exact: true }).click();
    await expect.poll(() => panel.evaluate(element => getComputedStyle(element, '::after').backdropFilter)).toBe('none');
    await panel.getByRole('button', { name: 'Make normal again', exact: true }).click();
    await slider.press('Home');
    await expect(slider).toHaveAttribute('aria-valuetext', 'Solid, 0%');
    await expect.poll(alpha).toBe(1);
    await expect.poll(savedStrength).toBe(0);
  } finally {
    await app.close();
  }
});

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
