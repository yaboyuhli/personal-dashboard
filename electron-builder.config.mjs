import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// Use the same ASAR reader as electron-builder to audit the finished archive.
const require = createRequire(import.meta.url);
const builderRequire = createRequire(require.resolve('electron-builder'));
const { listPackage } = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar');

export default {
  appId: 'io.github.yaboyuhli.personaldashboard',
  productName: 'Personal Dashboard',
  directories: { output: 'out' },
  artifactName: '${name}-${version}-${os}-${arch}.${ext}',
  files: ['package.json', 'dist/**/*', '!**/*.map', '!**/node_modules/**'], // Vite bundles every package
  asar: { smartUnpack: false },
  npmRebuild: false, // no native packages
  electronFuses: {
    runAsNode: true, // Preserve the option to launch the planned MCP helper with Electron's Node runtime.
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: true, // Playwright launches packaged builds with --inspect=0.
    resetAdHocDarwinSignature: true, // Re-sign the macOS bundle after flipping the fuses.
  },
  win: { target: [{ target: 'nsis', arch: ['x64'] }] },
  nsis: {
    oneClick: true,
    perMachine: false,
    allowElevation: false,
    packElevateHelper: false,
    deleteAppDataOnUninstall: false,
  },
  mac: {
    target: [
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] },
    ],
    identity: null,
    notarize: false,
  },
  async afterPack({ appOutDir, packager }) {
    const resources = packager.getResourcesDir(appOutDir);
    const archive = path.join(resources, 'app.asar');
    const entries = listPackage(archive).map(entry => entry.replaceAll('\\', '/').replace(/^\//, ''));
    for (const entry of entries) {
      if (entry === 'package.json' || entry === 'dist') continue;
      if (!entry.startsWith('dist/') ||
          /(?:^|\/)(?:node_modules|src|tests?|docs)(?:\/|$)|\.(?:map|[cm]?tsx?|jsx|md)$/i.test(entry)) {
        throw new Error(`Unexpected app.asar entry: ${entry}`);
      }
    }
    for (const entry of ['package.json', 'dist/main.mjs', 'dist/preload.cjs', 'dist/window/index.html']) {
      if (!entries.includes(entry)) throw new Error(`Missing app.asar entry: ${entry}`);
    }
    const loose = await readdir(resources);
    if (loose.includes('app.asar.unpacked') || loose.includes('app')) {
      throw new Error('Unexpected app content outside app.asar');
    }
  },
};
