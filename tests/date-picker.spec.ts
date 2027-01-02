import { test, expect, _electron as electron } from '@playwright/test';

test('the date picker clears, restores on Escape, and keeps changes on Done', async ({}, testInfo) => {
  const app = await electron.launch({
    args: [`--user-data-dir=${testInfo.outputPath('data')}`, 'out/electron/main.mjs'],
  });
  try {
    const page = await app.firstWindow();
    const resize = (width: number, height: number) => app.evaluate(({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setSize(w, h), [width, height]);
    await resize(1200, 900);
    await page.getByLabel('Profile name').fill('Personal');
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.getByRole('button', { name: 'Click anywhere to open your dashboard', exact: true }).click();
    await page.getByRole('navigation').getByRole('button', { name: 'Tasks', exact: true }).click();
    const due = page.getByLabel('Due date and time (optional)', { exact: true });
    const trigger = page.getByRole('button', { name: 'Open picker', exact: true });
    const picker = page.getByRole('dialog', { name: 'Choose date and time', exact: true });
    await due.fill('2035-06-15T14:30');
    await due.press('Alt+ArrowDown');
    await due.click();
    await expect(picker).toBeHidden();
    await expect(due).toBeFocused();
    await trigger.click();
    await expect(picker).toBeVisible();
    await trigger.click();
    await expect(picker).toBeHidden();
    await expect(trigger).toBeFocused();
    await resize(700, 500);
    await trigger.click();
    await picker.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(due).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(due).toHaveValue('2035-06-15T14:30');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await picker.getByRole('button', { name: 'Clear', exact: true }).click();
    await picker.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(due).toHaveValue('');
    await expect(trigger).toBeFocused();
  } finally {
    await app.close();
  }
});