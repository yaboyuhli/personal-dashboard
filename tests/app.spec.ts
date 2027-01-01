import { test, expect, _electron as electron } from '@playwright/test';

test('keeps tasks across restarts and isolates profiles in a sandboxed window', async ({}, testInfo) => {
  const launch = () => electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, '.'],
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

    await page.getByLabel('Task title').fill('Buy apples');
    await page.getByRole('button', { name: 'Add task' }).click();
    const task = page.getByRole('checkbox', { name: 'Buy apples' });
    await expect(task).toBeEnabled();
    await task.click(); // changes only after it is saved
    await expect(task).toBeChecked();
  } finally {
    await first.close();
  }

  const restarted = await launch();
  try {
    const page = await restarted.firstWindow();
    const task = page.getByRole('checkbox', { name: 'Buy apples' });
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
    expect(await page.evaluate(token => window.dashboard.call(token, 'tasks.list', null), oldToken))
      .toEqual({ ok: false, code: 'PROFILE_CHANGED' });

    await page.getByRole('button', { name: 'Personal', exact: true }).click();
    await expect(task).toBeChecked();
  } finally {
    await restarted.close();
  }
});
