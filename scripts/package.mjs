import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'electron-builder';
import config from '../electron-builder.config.mjs';

if (!['win32', 'darwin'].includes(process.platform)) {
  throw new Error('Package on Windows or macOS.');
}

const { name, productName, version, type, main, license } = JSON.parse(await readFile('package.json', 'utf8'));
// The staged manifest has no runtime dependencies because Vite bundles them.
const app = await mkdtemp(path.join(tmpdir(), 'dashboard-package-'));
try {
  await cp('dist', path.join(app, 'dist'), { recursive: true });
  await writeFile(path.join(app, 'package.json'), JSON.stringify({ name, productName, version, type, main, license }));
  await build({
    config: { ...config, directories: { ...config.directories, app } },
    publish: 'never',
  });
} finally {
  await rm(app, { recursive: true, force: true, maxRetries: 3 });
}
