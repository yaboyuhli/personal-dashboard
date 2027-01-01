import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkModules } from './check-modules.mjs';

try {
  const modules = await checkModules();
  const directory = new URL('../src/generated/', import.meta.url);
  await mkdir(directory, { recursive: true });

  const imports = (entries) => modules.flatMap((module, index) =>
    entries.map(entry =>
      `import ${entry}${index} from '../modules/${module.folder}/${path.basename(module[entry])}';`
    )
  ).join('\n');

  await writeFile(new URL('window.ts', directory), `${imports(['manifest', 'ui'])}
import type { ComponentType } from 'react';

export const modules: {
  manifest: { id: string; navigation: number; translations: { en: { navigation: string } } };
  Page: ComponentType;
}[] = [
${modules.map((_, index) => `  { manifest: manifest${index}, Page: ui${index} },`).join('\n')}
];
modules.sort((a, b) => a.manifest.navigation - b.manifest.navigation);
`);

  await writeFile(new URL('core.ts', directory), `${imports(['contracts', 'core'])}
import { register } from '../shared/modules.ts';

const entries = [
${modules.map((_, index) => `  ...register(contracts${index}, core${index}),`).join('\n')}
];

export const operations: Record<string, ReturnType<typeof register>[number]> =
  Object.fromEntries(entries.map(entry => [entry.name, entry]));
`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
