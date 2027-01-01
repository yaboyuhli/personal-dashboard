import { build } from 'vite';

await build();

for (const entry of [
  { input: 'src/core/entry.ts', format: 'es', name: 'main.mjs' },
  { input: 'src/preload.ts', format: 'cjs', name: 'preload.cjs' },
]) {
  await build({
    configFile: false,
    build: {
      target: 'es2023',
      minify: false,
      outDir: 'dist',
      emptyOutDir: false,
      rollupOptions: {
        input: entry.input,
        external: ['electron', /^node:/],
        output: { format: entry.format, entryFileNames: entry.name },
      },
    },
  });
}
