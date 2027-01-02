import assert from 'node:assert/strict';
import { access, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron as electron } from '@playwright/test';

if (!['win32', 'darwin'].includes(process.platform)) {
  throw new Error('Run the packaged check on Windows or macOS.');
}

const macDirectory = process.arch === 'arm64' ? 'mac-arm64' : 'mac';
const executablePath = path.resolve(process.platform === 'win32'
  ? 'out/win-unpacked/Personal Dashboard.exe'
  : `out/${macDirectory}/Personal Dashboard.app/Contents/MacOS/Personal Dashboard`);
await access(executablePath);
const data = await mkdtemp(path.join(tmpdir(), 'dashboard-packaged-check-'));
const timeout = 30_000;
const taskTitle = 'Buy apples';

async function checkStart(restart) {
  const started = performance.now();
  const instance = await electron.launch({ executablePath, args: [`--user-data-dir=${data}`], timeout });
  try {
    const page = await instance.firstWindow({ timeout });
    page.setDefaultTimeout(timeout);
    const profile = page.getByLabel('Profile name');
    const task = page.getByRole('checkbox', { name: taskTitle, exact: true });
    const welcome = page.getByRole('button', { name: 'Click anywhere to open your dashboard' });
    await (restart ? welcome : profile).waitFor({ state: 'visible' });
    const startup = performance.now() - started;

    const userData = await instance.evaluate(({ app }) => {
      if (!app.isPackaged) throw new Error('Expected a packaged Electron app');
      return app.getPath('userData');
    });
    assert.equal(await realpath(userData), await realpath(data));

    await delay(1_000);
    const workingSetKiB = await instance.evaluate(({ app }) =>
      app.getAppMetrics().reduce((total, { memory }) => total + memory.workingSetSize, 0));
    assert.ok(Number.isFinite(workingSetKiB) && workingSetKiB > 0, 'Missing working-set metrics');
    console.log(`${restart ? 'Restart' : 'First start'}: ${startup.toFixed(0)} ms, ${(workingSetKiB * 1024 / 1e6).toFixed(1)} MB idle working set`);

    if (restart) {
      await welcome.click();
      await task.waitFor({ state: 'visible' });
    } else {
      await profile.fill('Personal');
      await page.getByRole('button', { name: 'Create profile' }).click();
      await welcome.click();
      await page.getByRole('navigation').getByRole('button', { name: 'Home', exact: true })
        .waitFor({ state: 'visible' });
      await page.getByLabel('Task title').fill(taskTitle);
      await page.getByRole('button', { name: 'Add task' }).click();
      await task.waitFor({ state: 'visible' });
    }
  } finally {
    await instance.close();
  }
}

try {
  await checkStart(false);
  await checkStart(true);
} finally {
  await rm(data, { recursive: true, force: true, maxRetries: 5 });
}
