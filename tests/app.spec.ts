import { test, expect, _electron as electron } from '@playwright/test';

test('keeps tasks across restarts and isolates profiles in a sandboxed window', async ({}, testInfo) => {
  const launch = () => electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  const first = await launch();
  try {
    const page = await first.firstWindow();
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Tasks' })).toBeVisible();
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
      };
    });
    expect(result.require).toBeUndefined();
    expect(result.process).toBeUndefined();
    expect(result.list).toEqual({ ok: true, value: [] });
    expect(result.invalid).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.unknown).toEqual({ ok: false, code: 'UNKNOWN_OPERATION' });
    expect(result.prototype).toEqual({ ok: false, code: 'UNKNOWN_OPERATION' });

    const title = '<b>Buy apples</b> & oranges';
    const ask = () => first.evaluate((_app, taskTitle) => {
      const simulate: (title: string) => Promise<string> = Reflect.get(globalThis, 'simulateTask');
      return simulate(taskTitle);
    }, title);
    const permission = page.getByRole('checkbox', { name: 'Change tasks' });
    const dialog = page.getByRole('dialog');
    expect(await ask()).toBe('FORBIDDEN');
    await expect(dialog).toHaveCount(0);
    await expect(permission).not.toBeChecked();
    await permission.click(); // changes only after it is saved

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
    await page.getByRole('button', { name: 'Add task', exact: true }).click();
    const existing = page.getByRole('listitem').filter({ hasText: 'Existing task' });
    await expect(existing).toBeVisible();
    const existingElement = await existing.elementHandle();
    await taskTitle.fill('Still typing');
    await expect(taskTitle).toBeFocused();

    const approved = ask();
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    expect(await approved).toBe('OK');
    await expect(dialog).toHaveCount(0);
    const task = page.getByRole('checkbox', { name: title });
    await expect(task).toHaveCount(1);
    await expect(taskTitle).toHaveValue('Still typing');
    await expect(taskTitle).toBeFocused();
    expect(await existing.evaluate((item, before) => item === before, existingElement)).toBe(true);
    await task.click();
    await expect(task).toBeChecked();
    await expect(task).toBeFocused();
  } finally {
    await first.close();
  }

  const restarted = await launch();
  try {
    const page = await restarted.firstWindow();
    const permission = page.getByRole('checkbox', { name: 'Change tasks' });
    await expect(permission).toBeChecked();
    const task = page.getByRole('checkbox', { name: '<b>Buy apples</b> & oranges' });
    await expect(task).toBeChecked();
    const oldToken = await page.evaluate(async () => {
      const profiles = await window.dashboard.listProfiles();
      if (!profiles.ok || !profiles.value.active) throw new Error('Missing active profile');
      return profiles.value.active.token;
    });

    await page.getByLabel('Profile name').fill('Work');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await expect(page.getByText('There are no tasks yet.')).toBeVisible();
    await expect(task).toHaveCount(0);
    await expect(permission).not.toBeChecked();
    expect(await page.evaluate(token => window.dashboard.call(token, 'tasks.list', null), oldToken))
      .toEqual({ ok: false, code: 'PROFILE_CHANGED' });

    await page.getByRole('button', { name: 'Personal', exact: true }).click();
    await expect(task).toBeChecked();
    await expect(permission).toBeChecked();
  } finally {
    await restarted.close();
  }
});
