import { test, expect, _electron as electron } from '@playwright/test';

test('opens the Tasks page in a sandboxed window', async ({}, testInfo) => {
  const application = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, '.'], // never the real data
  });
  try {
    const page = await application.firstWindow();
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Tasks' })).toBeVisible();
    await expect(page.getByText('There are no tasks yet.')).toBeVisible();
    const result = await page.evaluate(async () => ({
      require: Reflect.get(globalThis, 'require'),
      process: Reflect.get(globalThis, 'process'),
      list: await window.dashboard.call('tasks.list', null),
      invalid: await window.dashboard.call('tasks.list', {}),
      unknown: await window.dashboard.call('missing', null),
      prototype: await window.dashboard.call('__proto__', null),
    }));
    expect(result.require).toBeUndefined();
    expect(result.process).toBeUndefined();
    expect(result.list).toEqual({ ok: true, value: [] });
    expect(result.invalid).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(result.unknown).toEqual({ ok: false, code: 'UNKNOWN_OPERATION' });
    expect(result.prototype).toEqual({ ok: false, code: 'UNKNOWN_OPERATION' });
  } finally {
    await application.close();
  }
});
