import { test, expect, _electron as electron } from '@playwright/test';
import { fakeChatGPT } from './chatgpt-fake.mjs';

test('docks the assistant with its draft and remembers the keyboard resize after reload', async ({}, testInfo) => {
  const fake = await fakeChatGPT();
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
    env: {
      ...process.env,
      DASHBOARD_CHATGPT_AUTH_ORIGIN: fake.origin,
      DASHBOARD_CHATGPT_API_ORIGIN: fake.origin,
    },
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow, shell }, origin) => {
      BrowserWindow.getAllWindows()[0].setSize(1280, 900);
      shell.openExternal = async (address: string) => {
        if (new URL(address).origin !== origin) throw new Error('Only the stand-in service may be opened');
        const response = await fetch(address, { redirect: 'error' });
        if (!response.ok) throw new Error(`Unexpected status ${response.status}`);
      };
    }, fake.origin);
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    const assistant = page.getByRole('navigation').getByRole('button', { name: 'Assistant', exact: true });
    await assistant.click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await panel.getByRole('button', { name: 'Connect ChatGPT', exact: true }).click();
    const message = panel.getByLabel('Message');
    await message.fill('An unfinished thought');
    const move = panel.getByRole('button', { name: 'Move to the bottom' });
    await move.click();
    await expect(message).toHaveValue('An unfinished thought');
    await expect(panel.getByRole('button', { name: 'Move to the side' })).toBeFocused();
    const resize = panel.getByRole('separator', { name: 'Resize assistant panel' });
    await expect(resize).toHaveAttribute('aria-orientation', 'horizontal');
    const size = Number(await resize.getAttribute('aria-valuenow')) + 16;
    await resize.press('ArrowUp');
    await expect(resize).toHaveAttribute('aria-valuenow', String(size));
    await expect(panel).toHaveCSS('height', `${size}px`);
    await expect(message).toHaveValue('An unfinished thought');

    await expect.poll(() => page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) return undefined;
      const stored = await window.dashboard.readPreferences(profiles.value.active.token);
      return stored.ok ? stored.value.assistantBottomHeight : undefined;
    })).toBe(size);
    const nav = page.getByRole('navigation');
    const calendar = nav.getByRole('button', { name: 'Calendar', exact: true });
    await nav.getByRole('button', { name: 'Notes', exact: true }).click();
    await page.getByLabel('Note body').fill('Unfinished note');
    await panel.getByRole('button', { name: 'Make large', exact: true }).click();
    await calendar.click();
    const leave = page.getByRole('dialog', { name: 'Leave without saving?' });
    await leave.getByRole('button', { name: 'Stay', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Make normal again' })).toBeVisible();
    await expect(calendar).not.toHaveAttribute('aria-current', 'page');
    await calendar.click();
    await leave.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(calendar).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(resize).toBeVisible();
    await expect(message).toHaveValue('An unfinished thought');

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 900));
    await expect(resize).toBeHidden();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('main')).toBeVisible();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    await assistant.click();
    await expect(message).toHaveValue('An unfinished thought');
    await message.clear();
    await page.reload();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await assistant.click();
    await expect(resize).toHaveAttribute('aria-orientation', 'horizontal');
    await expect(panel).toHaveCSS('height', `${size}px`);
  } finally {
    await app.close();
    fake.close();
  }
  expect(fake.errors).toEqual([]);
});

test('opens a note from search after checking for unsaved edits', async ({}, testInfo) => {
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  try {
    const page = await app.firstWindow();
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Notes', exact: true }).click();
    const title = page.getByLabel('Note title');
    const body = page.getByLabel('Note body');
    await title.fill('Packing');
    await body.fill('Bring the blue umbrella.');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Note saved.')).toBeVisible();
    await page.getByRole('button', { name: 'New note' }).click();
    await body.fill('Unfinished draft');

    const main = page.getByRole('main');
    const mainWidth = (await main.boundingBox())!.width;
    const search = nav.getByRole('search');
    const query = search.getByRole('searchbox', { name: 'Search query' });
    const result = search.getByRole('region', { name: 'Notes' }).getByRole('button', { name: /Packing/ });
    const leave = page.getByRole('dialog', { name: 'Leave without saving?' });
    const notesLink = nav.getByRole('button', { name: 'Notes', exact: true });
    await page.keyboard.press('ControlOrMeta+k');
    await expect(query).toBeFocused();
    expect((await main.boundingBox())!.width).toBeCloseTo(mainWidth, 1);
    await expect(notesLink).toBeVisible();
    await query.fill('umbrella');
    await expect(result).toContainText('Bring the blue umbrella.');
    await query.press('ArrowDown');
    await expect(result).toBeFocused();
    await result.press('Enter');
    await leave.getByRole('button', { name: 'Stay' }).click();
    await expect(leave).toHaveCount(0);
    await expect(search).toHaveCount(0);
    await expect(body).toHaveValue('Unfinished draft');
    await expect(body).toBeFocused();

    const searchButton = nav.getByRole('button', { name: 'Search', exact: true });
    await searchButton.click();
    await query.fill('umbrella');
    await expect(result).toBeVisible();
    await query.press('Escape');
    await expect(query).toHaveValue('');
    await expect(notesLink).toBeVisible();
    await query.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(searchButton).toBeFocused();

    await page.keyboard.press('ControlOrMeta+k');
    await query.fill('umbrella');
    await result.click();
    await leave.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(title).toHaveValue('Packing');
    await expect(body).toHaveValue('Bring the blue umbrella.');
  } finally {
    await app.close();
  }
});

test('keeps tasks across restarts and isolates profiles in a sandboxed window', async ({}, testInfo) => {
  test.setTimeout(60_000);
  const launch = () => electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  const first = await launch();
  try {
    const page = await first.firstWindow();
    await first.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    const nav = page.getByRole('navigation');
    const welcome = page.getByRole('region', { name: 'Welcome' });
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByLabel('Appearance').selectOption('dark');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await page.getByLabel('First page').selectOption('module:tasks');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await expect(welcome.getByText('Hi, Personal')).toBeVisible();
    await expect(welcome.getByRole('button', { name: 'Click anywhere to open your dashboard' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(welcome).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Tasks', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('There are no tasks yet.')).toBeVisible();
    const result = await page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) throw new Error('Missing active profile');
      const { token } = profiles.value.active;
      return {
        require: Reflect.get(globalThis, 'require'),
        process: Reflect.get(globalThis, 'process'),
        list: await window.dashboard.call(token, 'tasks.list', null),
        invalid: await window.dashboard.call(token, 'tasks.list', {}),
        unknown: await window.dashboard.call(token, 'missing', null),
        prototype: await window.dashboard.call(token, '__proto__', null),
        titleBarOk: await window.dashboard.setTitleBarColor('#abcdef'),
        titleBarShort: await window.dashboard.setTitleBarColor('#123'),
        titleBarAlpha: await window.dashboard.setTitleBarColor('#12345678'),
        titleBarCss: await window.dashboard.setTitleBarColor('red'),
        titleBarType: await window.dashboard.setTitleBarColor(123 as unknown as string),
        menuUnknown: await window.dashboard.menuCommand('reload' as never),
        menuType: await window.dashboard.menuCommand(123 as never),
      };
    });
    expect(result.require).toBeUndefined();
    expect(result.process).toBeUndefined();
    expect(result.list).toEqual({ ok: true, value: [] });
    expect(result.invalid).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.unknown).toEqual({ ok: false, code: 'UNKNOWN_OPERATION' });
    expect(result.prototype).toEqual({ ok: false, code: 'UNKNOWN_OPERATION' });
    expect(result.titleBarOk).toEqual({ ok: true, value: null });
    expect(result.titleBarShort).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.titleBarAlpha).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.titleBarCss).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.titleBarType).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.menuUnknown).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.menuType).toEqual({ ok: false, code: 'INVALID_INPUT' });

    const title = '<b>Buy apples</b> & oranges';
    const ask = () => first.evaluate((_app, taskTitle) => {
      const simulate: (title: string) => Promise<string> = Reflect.get(globalThis, 'simulateTask');
      return simulate(taskTitle);
    }, title);
    const permission = page.getByRole('checkbox', { name: 'Change tasks' });
    const dialog = page.getByRole('dialog');
    expect(await ask()).toBe('FORBIDDEN');
    await expect(dialog).toHaveCount(0);
    await nav.getByRole('button', { name: 'Settings' }).click();
    const themes = page.getByRole('region', { name: 'Themes' });
    await themes.getByRole('button', { name: 'Create a copy' }).click();
    await themes.getByLabel('Theme name').fill('Evening');
    await themes.getByLabel('Background', { exact: true }).fill('#241129');
    await themes.getByRole('button', { name: 'Save theme' }).click();
    await expect(themes.getByRole('button', { name: 'Evening' })).toHaveAttribute('aria-pressed', 'true');
    await expect(permission).not.toBeChecked();
    await permission.click(); // changes only after it is saved
    await expect(permission).toBeChecked();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();

    const refused = ask();
    await expect(dialog.getByText('Add task', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Risk · Write')).toBeVisible();
    await expect(dialog.locator('pre')).toHaveText(JSON.stringify({ title }, null, 2));
    await expect(dialog.locator('pre b')).toHaveCount(0);
    const refuse = dialog.getByRole('button', { name: 'Refuse' });
    await expect(refuse).toBeFocused();
    await refuse.click();
    expect(await refused).toBe('APPROVAL_DENIED');
    await expect(dialog).toHaveCount(0); // the page takes no input until it has closed
    await expect(page.getByText('There are no tasks yet.')).toBeVisible();

    const taskTitle = page.getByLabel('Task title');
    await taskTitle.fill('Existing task');
    await page.getByLabel('Due date and time (optional)', { exact: true }).fill('2035-06-15T14:30');
    await page.getByRole('button', { name: 'Add task', exact: true }).click();
    const existing = page.getByRole('listitem').filter({ hasText: 'Existing task' });
    await expect(existing).toBeVisible();
    await expect(existing.locator('time')).toBeVisible();
    const existingElement = await existing.elementHandle();
    await taskTitle.fill('Still typing');
    await expect(taskTitle).toBeFocused();

    const approved = ask();
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    expect(await approved).toBe('OK');
    await expect(dialog).toHaveCount(0);
    const task = page.getByRole('checkbox', { name: title });
    await expect(page.getByRole('region', { name: 'Next tasks' }).getByRole('checkbox', { name: title })).toBeVisible();
    await expect(taskTitle).toHaveValue('Still typing');
    await expect(taskTitle).toBeFocused();
    expect(await existing.evaluate((item, before) => item === before, existingElement)).toBe(true);
    await nav.getByRole('button', { name: 'Tasks', exact: true }).click();
    await dialog.getByRole('button', { name: 'Leave', exact: true }).click(); // the typed title would be lost
    await expect(dialog).toHaveCount(0);
    await task.click();
    await expect(task).toBeChecked();
    await expect(task).toBeFocused();

    await nav.getByRole('button', { name: 'Notes', exact: true }).click();
    await page.getByLabel('Note title').fill('Groceries');
    const body = page.getByLabel('Note body');
    await body.fill('Buy apples.');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Note saved.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Notes list' }).getByRole('button', { name: /Groceries/ })).toBeVisible();

    const remove = page.getByRole('button', { name: 'Delete', exact: true });
    await remove.click();
    const confirmDelete = page.getByRole('alertdialog');
    await confirmDelete.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmDelete).toHaveCount(0);
    await expect(remove).toBeFocused();

    await body.fill('Buy apples and pears.');
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    const leave = page.getByRole('dialog', { name: 'Leave without saving?' });
    const stay = leave.getByRole('button', { name: 'Stay' });
    await expect(stay).toBeFocused();
    await stay.click();
    await expect(leave).toHaveCount(0);
    await expect(body).toHaveValue('Buy apples and pears.');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Note saved.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Notes list' }).getByText(/Buy apples and pears/)).toBeVisible();

    // Going back shows the last data in the very first frame, without a loading text.
    await page.evaluate(() => {
      const seen = window as unknown as { sawLoading: boolean };
      seen.sawLoading = false;
      new MutationObserver(() => {
        if (document.body.textContent?.includes('Loading')) seen.sawLoading = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Latest notes' }).getByText('Groceries')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { sawLoading: boolean }).sawLoading)).toBe(false);

    await test.step('Move, resize, drag, overlap, card off, hide and save Home widgets', async () => {
      const widgets = page.getByRole('group', { name: 'Widgets', exact: true });
      await page.getByRole('button', { name: 'Customize', exact: true }).press('Enter');
      const notes = widgets.getByRole('region', { name: 'Latest notes' });
      const move = notes.getByRole('button', { name: 'Move Latest notes' });
      const resize = notes.getByRole('button', { name: 'Resize Latest notes' });
      await move.scrollIntoViewIfNeeded();
      await move.press('ArrowDown');
      await expect(move).toBeFocused();
      await expect(page.getByRole('status').filter({ hasText: 'Latest notes, column 61, row 41' })).toBeAttached();
      await resize.scrollIntoViewIfNeeded();
      await resize.press('ArrowDown');
      await expect(page.getByRole('status').filter({ hasText: '60 columns wide, 104 rows high' })).toBeAttached();

      await move.scrollIntoViewIfNeeded();
      await notes.evaluate(widget => Promise.allSettled(widget.getAnimations().map(({ finished }) => finished)));
      const handle = (await move.boundingBox())!;
      const gap = await widgets.evaluate(grid => parseFloat(getComputedStyle(grid).columnGap));
      const cell = ((await widgets.boundingBox())!.width + gap) / 12;
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      try {
        await page.mouse.move(handle.x + handle.width / 2 - cell, handle.y + handle.height / 2, { steps: 5 });
        await expect(page.locator('.home-drop-outline')).toBeVisible();
      } finally {
        await page.mouse.up();
      }
      await expect(page.getByRole('status').filter({ hasText: 'Latest notes, column 51, row 41' })).toBeAttached();
      const tasks = widgets.getByRole('region', { name: 'Next tasks' });
      await expect(tasks.locator('.home-widget-toolbar')).toHaveCSS('pointer-events', 'none');
      await notes.getByRole('button', { name: 'Card for Latest notes' }).click();
      await expect(notes).toHaveAttribute('data-card', 'false');
      const hideTasks = widgets.getByRole('button', { name: 'Hide Next tasks', exact: true });
      await hideTasks.scrollIntoViewIfNeeded();
      await hideTasks.press('Enter');
      await expect(page.getByRole('button', { name: 'Add back' })).toBeFocused();
      await page.getByRole('button', { name: 'Save layout' }).click();
      await expect(page.getByRole('button', { name: 'Undo last change' })).toBeVisible();
    });

    // Use a moment a few seconds away so the window stays open across the deadline.
    await nav.getByRole('button', { name: 'Tasks', exact: true }).click();
    const typing = page.getByLabel('Task title');
    await typing.focus();
    const added = await page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) throw new Error('Missing active profile');
      return window.dashboard.call(profiles.value.active.token, 'reminders.add', {
        title: 'Call mum',
        due_at: new Date(Date.now() + 3_000).toISOString(),
      });
    });
    expect(added.ok).toBe(true);
    const message = page.getByRole('status').filter({ hasText: 'Now due: Call mum' });
    await expect(message).toHaveCount(0);
    await expect(message).toBeVisible({ timeout: 15_000 });
    await expect(typing).toBeFocused();
    const moved = await page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) throw new Error('Missing active profile');
      const { token } = profiles.value.active;
      const due = await window.dashboard.due(token);
      const item = due.ok && due.value.items.find(item => item.title === 'Call mum');
      if (!item) throw new Error('Missing due reminder');
      return window.dashboard.call(token, 'reminders.edit', {
        id: item.id, title: item.title, due_at: new Date(Date.now() + 3_000).toISOString(),
      });
    });
    expect(moved.ok).toBe(true);
    await expect(message).toHaveCount(0);
    await expect(message).toBeVisible({ timeout: 15_000 });
    await expect(message).toHaveCount(1);
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
    const due = nav.getByRole('button', { name: 'Due (1)', exact: true });
    await due.press('Enter');
    await expect(due).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Due', exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Call mum', exact: true })).toBeVisible();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Due now' }).getByText('Call mum')).toBeVisible();
    await expect(message).toHaveCount(0);
  } finally {
    const cancel = first.windows()[0]?.locator('.home-bar').getByRole('button', { name: 'Cancel', exact: true });
    if (await cancel?.isVisible()) await cancel.click({ timeout: 2_000 });
    await first.close();
  }

  const restarted = await launch();
  try {
    const page = await restarted.firstWindow();
    await restarted.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    const nav = page.getByRole('navigation');
    const welcome = page.getByRole('region', { name: 'Welcome' });
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Tasks', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(welcome).toHaveCount(0);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(36, 17, 41)');
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    const widgets = page.getByRole('group', { name: 'Widgets', exact: true });
    const dueSection = page.getByRole('region', { name: 'Due now' });
    await expect(dueSection.getByRole('button', { name: 'Call mum', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Now due: Call mum' })).toHaveCount(0);
    await dueSection.getByRole('button', { name: 'Complete Call mum' }).click();
    await expect(dueSection).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Due (0)', exact: true })).toBeVisible();
    const notes = widgets.getByRole('region', { name: 'Latest notes' });
    await expect(widgets).toHaveAttribute('data-wide', 'true');
    await expect(notes).toHaveAttribute('data-card', 'false');
    const gap = await widgets.evaluate(grid => parseFloat(getComputedStyle(grid).columnGap));
    await expect(notes).toHaveCSS('inset-block-start', '160px');
    await expect(notes).toHaveCSS('height', `${104 * 4 - gap}px`);
    const gridBox = (await widgets.boundingBox())!;
    const notesBox = (await notes.boundingBox())!;
    expect(notesBox.x - gridBox.x).toBeCloseTo(50 * (gridBox.width + gap) / 120, 1);
    await expect(widgets.getByRole('heading', { level: 2 })).toHaveText(['Greeting', 'Latest notes']);
    await page.getByRole('button', { name: 'Customize', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Add back' }).press('Enter');
    await expect(widgets.getByRole('heading', { level: 2 })).toHaveText(['Greeting', 'Latest notes', 'Next tasks']);
    await page.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await nav.getByRole('button', { name: 'Tasks', exact: true }).click();
    const permission = page.getByRole('checkbox', { name: 'Change tasks' });
    const task = page.getByRole('checkbox', { name: '<b>Buy apples</b> & oranges' });
    await expect(task).toBeChecked();
    const existing = page.getByRole('listitem').filter({ hasText: 'Existing task' });
    await expect(existing.locator('time')).toBeVisible();
    await existing.getByRole('button', { name: 'Change date Existing task', exact: true }).press('Enter');
    const due = existing.getByLabel('Due date and time', { exact: true });
    await expect(due).toBeFocused();
    await expect(due).toHaveValue('2035-06-15T14:30');

    const calendarDays = await page.evaluate(() => [2, 3].map(offset => {
      const day = new Date();
      day.setDate(day.getDate() + offset);
      const pad = (value: number) => String(value).padStart(2, '0');
      return {
        input: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T14:30`,
        label: new Intl.DateTimeFormat(undefined, { dateStyle: 'full', calendar: 'gregory' }).format(day),
        month: new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', calendar: 'gregory' }).format(day),
      };
    }));
    const calendar = nav.getByRole('button', { name: 'Calendar', exact: true });
    async function chooseDay(index: number) {
      const { label, month } = calendarDays[index];
      const grid = page.getByRole('grid');
      const cell = grid.getByRole('button', { name: label, exact: true });
      await expect(grid).toBeVisible();
      if (!await cell.count()) {
        const previous = index === 0 && await page.getByRole('heading', { name: calendarDays[1].month, exact: true }).count();
        await page.getByRole('button', { name: previous ? 'Previous month' : 'Next month', exact: true }).click();
        await expect(page.getByRole('heading', { name: month, exact: true })).toBeVisible();
      }
      await cell.click({ position: { x: 12, y: 12 } }); // The day number; events may cover the middle.
      return page.getByRole('region', { name: label, exact: true });
    }

    await due.fill(calendarDays[0].input);
    await existing.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(due).toHaveCount(0);
    await calendar.click();
    await (await chooseDay(0)).getByRole('button', { name: 'Full form', exact: true }).click().then(() => calendar.click());
    await (await chooseDay(0)).getByRole('button', { name: 'Existing task', exact: true }).click();
    await page.getByRole('dialog', { name: 'Existing task' }).getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
    await expect(existing.getByRole('checkbox')).toBeFocused();
    await existing.getByRole('button', { name: 'Change date Existing task', exact: true }).click();
    await due.fill(calendarDays[1].input);
    await existing.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(due).toHaveCount(0);
    await calendar.click();
    await expect((await chooseDay(0)).getByText('There are no calendar items for this day.')).toBeVisible();
    await expect((await chooseDay(1)).getByRole('button', { name: 'Existing task', exact: true })).toBeVisible();

    const quickDay = await chooseDay(0);
    await quickDay.getByRole('button', { name: 'Quick add', exact: true }).click();
    const quickAdd = quickDay.getByRole('form', { name: 'Quick add' });
    await quickAdd.getByLabel('Module').selectOption('tasks');
    await quickAdd.getByLabel('Time', { exact: true }).fill('14:30');
    await quickAdd.getByLabel('Title').fill('Quick calendar task');
    await quickAdd.evaluate(form => {
      for (let attempt = 0; attempt < 2; attempt++) {
        form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
      }
    });
    await expect(quickDay.getByRole('button', { name: 'Quick calendar task', exact: true })).toHaveCount(1);
    await quickDay.getByRole('button', { name: 'Quick calendar task', exact: true }).press('Enter');
    const preview = page.getByRole('dialog', { name: 'Quick calendar task' });
    await preview.getByRole('button', { name: 'Move', exact: true }).click();
    await preview.getByLabel('Date and time').fill(calendarDays[1].input);
    await preview.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('region', { name: calendarDays[1].label, exact: true })
      .getByRole('button', { name: 'Quick calendar task', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(quickDay.getByRole('button', { name: 'Quick calendar task', exact: true })).toBeVisible();

    await nav.getByRole('button', { name: 'Tasks', exact: true }).click();
    await existing.getByRole('button', { name: 'Change date Existing task', exact: true }).click();
    await existing.getByRole('button', { name: 'Remove date', exact: true }).press('Enter');
    await expect(existing.locator('time')).toHaveCount(0);
    await expect(due).toHaveCount(0);
    await expect(existing.getByRole('button', { name: 'Add date Existing task', exact: true })).toBeFocused();
    const oldToken = await page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) throw new Error('Missing active profile');
      return profiles.value.active.token;
    });

    await nav.getByRole('button', { name: 'Settings' }).click();
    await expect(permission).toBeChecked();
    const create = page.getByRole('form', { name: 'New profile', exact: true });
    await create.getByLabel('Profile name').fill('Work');
    await create.getByLabel('Appearance').selectOption('light');
    await create.getByRole('button', { name: 'Create profile' }).click();
    await welcome.getByRole('button', { name: 'Click anywhere to open your dashboard' }).click();
    await expect(nav.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(page.getByText('There are no tasks yet.')).toBeVisible();
    await expect(task).toHaveCount(0);
    const themes = page.getByRole('region', { name: 'Themes' });

    await nav.getByRole('button', { name: 'Settings' }).click();
    await expect(permission).not.toBeChecked();
    await expect(themes.getByRole('button', { name: 'Evening' })).toHaveCount(0);
    await themes.getByRole('button', { name: 'Forest' }).click();
    await expect(themes.getByRole('button', { name: 'Forest' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(token => window.dashboard.call(token, 'tasks.list', null), oldToken))
      .toEqual({ ok: false, code: 'PROFILE_CHANGED' });

    await page.getByRole('button', { name: 'Personal', exact: true }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Tasks', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(welcome).toHaveCount(0);
    await expect(task).toBeChecked();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(36, 17, 41)');
    await nav.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Work', exact: true }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(237, 245, 236)');
  } finally {
    const cancel = restarted.windows()[0]?.locator('.home-header').getByRole('button', { name: 'Cancel', exact: true });
    if (await cancel?.isVisible()) await cancel.click({ timeout: 2_000 });
    await restarted.close();
  }
});

test('task widget leaving, unticking, focus transfer, motion off, and widget drag', async ({}, testInfo) => {
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    await page.getByLabel('Profile name').fill('Motion');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();

    const widget = page.getByRole('region', { name: 'Next tasks' });
    const title = widget.getByLabel('Task title');
    const add = widget.getByRole('button', { name: 'Add task', exact: true });

    for (let i = 1; i <= 7; i++) {
      await title.fill(`Task ${i}`);
      await add.click();
    }
    const first = widget.getByRole('checkbox', { name: 'Task 1' });
    const second = widget.getByRole('checkbox', { name: 'Task 2' });
    const third = widget.getByRole('checkbox', { name: 'Task 3' });
    await expect(first).toBeVisible();

    // With seven open tasks, unticking during leaving keeps the first row visible.
    await first.focus();
    await first.press('Space');
    await expect(widget.locator('li', { hasText: 'Task 1' })).toHaveAttribute('data-leaving', 'hold');
    await expect(first).toBeVisible();
    await first.press('Space');
    await expect(first).not.toBeChecked();
    await page.waitForTimeout(800);
    await expect(first).toBeVisible();

    // Completing a focused task removes it and moves focus to the next task.
    await first.focus();
    await first.press('Space');
    await expect(widget.locator('li', { hasText: 'Task 1' })).toHaveAttribute('data-leaving', 'hold');
    await expect(first).toHaveCount(0, { timeout: 3_000 });
    await expect(second).toBeFocused();

    // Pointer-dragging the first widget below the second keeps the move.
    const widgets = page.getByRole('group', { name: 'Widgets', exact: true });
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    const firstWidget = widgets.getByRole('region', { name: 'Next tasks' });
    const secondWidget = widgets.getByRole('region', { name: 'Latest notes' });
    const firstHeader = firstWidget.locator('.home-widget-header');
    const firstBox = (await firstHeader.boundingBox())!;
    const secondBox = (await secondWidget.boundingBox())!;
    await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
    await page.mouse.down();
    try {
      await page.mouse.move(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height + 32, { steps: 8 });
      await expect(page.locator('.home-drop-outline')).toBeVisible();
    } finally {
      await page.mouse.up();
    }
    await expect.poll(async () => (await widgets.getByRole('region', { name: 'Next tasks' }).boundingBox())!.y)
      .toBeGreaterThan(firstBox.y + 32);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    // With Motion Off, the row leaves immediately without leaving animation.
    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('region', { name: 'Profile preferences' }).getByLabel('Motion').selectOption('off');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
    await nav.getByRole('button', { name: 'Home', exact: true }).click();

    await second.focus();
    await second.press('Space');
    await expect(widget.locator('li[data-leaving]')).toHaveCount(0);
    await expect(second).toHaveCount(0);
    await expect(third).toBeFocused();
  } finally {
    const cancel = app.windows()[0]?.locator('.home-bar').getByRole('button', { name: 'Cancel', exact: true });
    if (await cancel?.isVisible()) await cancel.click({ timeout: 2_000 });
    await app.close();
  }
});


test('builds a Playground widget, keeps entries across restart, hides and restores on Home, and deletes for good', async ({}, testInfo) => {
  test.setTimeout(60_000);
  const launch = () => electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  const first = await launch();
  try {
    const page = await first.firstWindow();
    page.setDefaultTimeout(10_000);
    await first.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();

    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'Playground', exact: true }).click();

    // Start from an example and use it with sample data
    await page.getByRole('button', { name: 'Habit Week' }).click();
    await expect(page.getByText('Sample data', { exact: true })).toBeVisible();
    const preview = page.getByRole('region', { name: 'Habit Week' });
    await preview.getByLabel('Habit', { exact: true }).fill('Sample stretch');
    await preview.getByRole('button', { name: 'Add habit' }).click();
    await expect(preview.getByText('Sample stretch')).toBeVisible();

    // Add to dashboard and see it on Home
    await page.getByRole('button', { name: 'Add to dashboard' }).click();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    const widget = page.getByRole('region', { name: 'Habit Week' });
    await expect(widget).toBeVisible();

    // Add a real entry on Home
    await widget.getByLabel('Habit', { exact: true }).fill('Evening walk');
    await widget.getByRole('button', { name: 'Add habit' }).click();
    await expect(widget.getByText('Evening walk')).toBeVisible();
  } finally {
    await first.close();
  }

  // Restart and verify the entry is still there
  const second = await launch();
  try {
    const page = await second.firstWindow();
    await second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    const nav = page.getByRole('navigation');
    const widget = page.getByRole('region', { name: 'Habit Week' });
    await expect(widget.getByText('Evening walk')).toBeVisible();

    // Hide it on Home and bring it back
    await page.getByRole('button', { name: 'Customize' }).click();
    await page.getByRole('region', { name: 'Habit Week' }).hover();
    await page.getByRole('button', { name: 'Hide Habit Week' }).click();
    await page.getByRole('button', { name: 'Save layout' }).click();
    await expect(widget).toHaveCount(0);

    await page.getByRole('button', { name: 'Customize' }).click();
    await page.getByRole('button', { name: 'Add back' }).click();
    await page.getByRole('button', { name: 'Save layout' }).click();
    await expect(widget.getByText('Evening walk')).toBeVisible();

    // Delete for good in Playground
    await nav.getByRole('button', { name: 'Playground', exact: true }).click();
    await page.getByRole('button', { name: 'Delete for good' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete widget for good?' });
    await expect(dialog).toContainText('1 saved entry');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Delete for good' }).click();
    await expect(page.getByText('No widgets yet. Pick an example to begin.')).toBeVisible();
  } finally {
    await second.close();
  }
});

test('customizes the welcome and opens Home after restart', async ({}, testInfo) => {
  const launch = () => electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  const first = await launch();
  try {
    const page = await first.firstWindow();
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    const welcome = page.getByRole('region', { name: 'Welcome', exact: true });
    await expect(welcome.getByText('Hi, Personal')).toBeVisible();
    await welcome.getByRole('button', { name: 'Words of the day settings' }).click();
    const settings = page.getByRole('region', { name: 'Welcome', exact: true });
    await settings.getByRole('button', { name: 'Remove chip 3' }).click();
    await settings.getByRole('button', { name: 'Remove chip 3' }).click();
    await settings.getByRole('button', { name: 'Remove chip 3' }).click();
    await settings.getByRole('switch', { name: 'Use Words of wisdom' }).uncheck();
    await settings.getByRole('button', { name: 'Add list', exact: true }).click();
    await settings.getByRole('button', { name: 'Add text', exact: true }).click();
    await settings.getByLabel('Text', { exact: true }).fill('A line for today.');
    await settings.getByRole('button', { name: 'Save Welcome' }).click();
    await expect(settings.getByText('Welcome saved.')).toBeVisible();
  } finally {
    await first.close();
  }
  const restarted = await launch();
  try {
    const page = await restarted.firstWindow();
    const welcome = page.getByRole('region', { name: 'Welcome', exact: true });
    const orbit = welcome.getByRole('list');
    await expect(orbit.getByRole('listitem')).toHaveCount(2);
    await expect(orbit.getByText('Tasks today')).toBeVisible();
    await expect(orbit.getByText('Next up')).toBeVisible();
    await expect(welcome.getByText('A line for today.')).toBeVisible();
    await welcome.getByText('Hi, Personal').click();
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Home', exact: true }))
      .toHaveAttribute('aria-current', 'page');
  } finally {
    await restarted.close();
  }
});

test('uses the themed menu bar for View zoom and Edit paste', async ({}, testInfo) => {
  test.skip(process.platform === 'darwin', 'macOS uses the system menu bar');
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 900));
    await page.getByLabel('Profile name').fill('Menu');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Welcome' })).toHaveCount(0);

    const menubar = page.getByRole('menubar', { name: 'Application menu' });
    await menubar.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const editMenu = page.getByRole('menu', { name: 'Edit' });
    await expect(editMenu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editMenu).toBeHidden();

    await page.keyboard.press('F10');
    await expect(menubar.getByRole('menuitem', { name: 'File', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(menubar.getByRole('menuitem', { name: 'View', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const viewMenu = page.getByRole('menu', { name: 'View' });
    await expect(viewMenu.getByRole('menuitem', { name: 'Zoom in' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getZoomLevel())).toBeGreaterThan(0);

    await page.keyboard.press('F10');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(viewMenu.getByRole('menuitem', { name: 'Normal size' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getZoomLevel())).toBe(0);

    const copied = await app.evaluate(({ clipboard }) => {
      const before = clipboard.readText();
      clipboard.writeText('Pasted from menu');
      return before;
    });
    const taskTitle = page.getByLabel('Task title');
    await taskTitle.focus();
    await menubar.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await page.getByRole('menu', { name: 'Edit' }).getByRole('menuitem', { name: 'Paste' }).click();
    await expect(taskTitle).toHaveValue('Pasted from menu');
    await app.evaluate(({ clipboard }, before) => clipboard.writeText(before), copied);
    // Unsaved text would keep the window open.
    await taskTitle.fill('');
  } finally {
    await app.close();
  }
});
