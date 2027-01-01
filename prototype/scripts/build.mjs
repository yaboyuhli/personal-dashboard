import { isBuiltin } from 'node:module';
import { build } from 'vite';

const entries = [
  { format: 'es', input: { main: 'src/main.ts', 'tool-helper': 'src/tool-helper.ts', simulate: 'src/simulate.ts' }, extension: 'mjs' },
  { format: 'cjs', input: { preload: 'src/preload.ts' }, extension: 'cjs' },
];
for (const { format, input, extension } of entries) {
  await build({
    configFile: false,
    ssr: { noExternal: true }, // bundle packages, so the packaged app needs no node_modules
    build: {
      ssr: true, // Node code: keep process.env as it is
      outDir: 'dist', emptyOutDir: false, target: 'node22', minify: false,
      rollupOptions: {
        input,
        external: id => id === 'electron' || isBuiltin(id),
        output: { format, entryFileNames: '[name].' + extension, chunkFileNames: '[name]-[hash].mjs' },
      },
    },
  });
}
