import { build } from 'vite';

await build({
  configFile: false,
  build: {
    target: 'es2023',
    minify: false,
    outDir: 'out/electron',
    rollupOptions: {
      input: 'tests/electron-entry.ts',
      external: ['electron', /^node:/],
      output: { format: 'es', entryFileNames: 'main.mjs' },
    },
  },
});
