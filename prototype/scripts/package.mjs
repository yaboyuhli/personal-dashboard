import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { packager } from '@electron/packager';

const require = createRequire(import.meta.url);
await rm('out', { recursive: true, force: true });
await mkdir('out/app', { recursive: true });
await cp('dist', 'out/app/dist', { recursive: true, filter: file => !file.endsWith('simulate.mjs') });
await writeFile('out/app/package.json', JSON.stringify({
  name: 'dashboard-prototype', productName: 'Dashboard Prototype', version: '0.0.0', type: 'module', main: 'dist/main.mjs',
}));
const [folder] = await packager({
  dir: 'out/app', out: 'out', asar: true, overwrite: true,
  electronVersion: require('electron/package.json').version,
});
console.log(folder);
