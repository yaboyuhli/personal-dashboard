import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { checkModules } from './check-modules.mjs';

test('module checker reports the file and reason for broken modules', async () => {
  const temporary = await mkdtemp(path.join(process.cwd(), '.module-check-'));
  try {
    const cases = [
      ['missing core', { 'alpha/core.ts': null }, 'alpha/core', /expected exactly one/],
      ['reserved id', { 'alpha/manifest.ts': manifest('core') }, 'alpha/manifest.ts', /reserved module id/],
      ['duplicate id', { 'beta/manifest.ts': manifest('alpha') }, 'beta/manifest.ts', /duplicate module id/],
      ['folder mismatch', { 'alpha/manifest.ts': manifest('other') }, 'alpha/manifest.ts', /differs from module id/],
      ['duplicate operation', { 'alpha/contracts.ts': contracts('alpha.list', 'alpha.list') }, 'alpha/contracts.ts', /duplicate operation name/],
      ['undeclared permission', { 'alpha/manifest.ts': manifest('alpha', []) }, 'alpha/contracts.ts', /undeclared permission/],
      ['operation namespace', { 'alpha/contracts.ts': contracts('beta.list') }, 'alpha/contracts.ts', /operation must use the alpha\. prefix/],
      ['tool characters', { 'alpha/contracts.ts': contracts('alpha.some list') }, 'alpha/contracts.ts', /invalid AI tool name/],
      ['tool length', { 'alpha/contracts.ts': contracts(`alpha.${'x'.repeat(43)}`) }, 'alpha/contracts.ts', /invalid AI tool name/],
      ['tool collision', { 'alpha/contracts.ts': contracts('alpha.a_b', 'alpha.a.b') }, 'alpha/contracts.ts', /AI tool name collision/],
      ['missing en', { 'alpha/manifest.ts': manifest('alpha', ['alpha.read'], {}) }, 'alpha/manifest.ts', /translations\.en/],
      ['missing en navigation', { 'alpha/manifest.ts': manifest('alpha', ['alpha.read'], { en: {} }) }, 'alpha/manifest.ts', /missing en navigation text/],
      ['missing permission label', { 'alpha/manifest.ts': manifest('alpha', ['alpha.read'], { en: { navigation: 'Alpha' } }) },
        'alpha/manifest.ts', /missing English label for permission/],
      ['missing operation label', { 'alpha/contracts.ts': contracts('alpha.other') },
        'alpha/contracts.ts', /missing English label for operation/],
      ['widget namespace', { 'alpha/ui.ts': widgets(['beta.latest', 'navigation']) },
        'alpha/ui.ts', /widget must use the alpha\. prefix/],
      ['duplicate widget', { 'alpha/ui.ts': widgets(['alpha.latest', 'navigation'], ['alpha.latest', 'navigation']) },
        'alpha/ui.ts', /duplicate widget id/],
      ['missing widget title', { 'alpha/ui.ts': widgets(['alpha.latest', 'missing']) },
        'alpha/ui.ts', /missing English title for widget/],
      ['re-exported widget', {
        'alpha/ui.ts': "export { default, widgets } from './widget.ts'",
        'alpha/widget.ts': widgets(['beta.latest', 'navigation']),
      }, 'alpha/ui.ts', /widget must use the alpha\. prefix/],
      ['foreign module', { 'alpha/ui.ts': "export {default} from '../beta/ui.ts'" }, 'alpha/ui.ts', /imports another module/],
      ['ui core', { 'alpha/ui.ts': "void import('./core.ts')" }, 'alpha/ui.ts', /ui cannot import core/],
      ['ui node', { 'alpha/ui.ts': "require('node:fs')" }, 'alpha/ui.ts', /ui cannot import Node or Electron/],
      ['ui electron', { 'alpha/ui.ts': "import 'electron'" }, 'alpha/ui.ts', /ui cannot import Node or Electron/],
      ['core ui', { 'alpha/core.ts': "export * from './ui.ts'" }, 'alpha/core.ts', /core cannot import ui or React/],
      ['core react', { 'alpha/core.ts': "import 'react/jsx-runtime'" }, 'alpha/core.ts', /core cannot import ui or React/],
      ['manifest ui', { 'alpha/manifest.ts': "import './ui.ts'" }, 'alpha/manifest.ts', /manifest cannot import ui or core/],
      ['contracts core', { 'alpha/contracts.ts': "import './core.ts'" }, 'alpha/contracts.ts', /contracts cannot import ui or core/],
      ['window core', { '../window/shell.ts': "import '../core/main.ts'", '../core/main.ts': '' }, 'window/shell.ts', /window cannot import core/],
      ['transitive ui core', {
        'alpha/ui.ts': "import './helper.ts'",
        'alpha/helper.ts': "import './core.ts'",
      }, 'alpha/helper.ts', /ui cannot import core/],
    ];
    for (const [index, [label, changes, file, reason]] of cases.entries()) {
      const root = path.join(temporary, String(index));
      await fixture(root, changes);
      await assert.rejects(checkModules(root), error => {
        assert.ok(error.message.replaceAll('\\', '/').includes(`/${file}:`), error.message);
        assert.match(error.message, reason);
        return true;
      }, label);
    }

    const valid = path.join(temporary, 'valid');
    await fixture(valid, {
      'gamma/manifest.ts': manifest('gamma'),
      'gamma/contracts.ts': contracts('gamma.list'),
      'gamma/core.ts': "export default { 'gamma.list': () => [] }",
      'gamma/ui.ts': widgets(['gamma.latest', 'navigation']),
    });
    assert.deepEqual((await checkModules(valid)).map(module => module.data.id), ['alpha', 'beta', 'gamma']);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

function manifest(id, permissions = [`${id}.read`], translations) {
  return `export default ${JSON.stringify({ id, navigation: 0, icon: 'home', permissions: Object.fromEntries(permissions.map(name => [name, name])),
    translations: translations ?? { en: {
      navigation: id, [`${id}.read`]: 'Read', [`${id}.list`]: 'List',
      [`${id}.a_b`]: 'First', [`${id}.a.b`]: 'Second',
    } } })}`;
}

function widgets(...entries) {
  return `export default function Page() { return null }
    export const widgets = [${entries.map(([id, titleKey]) =>
      `{ id: ${JSON.stringify(id)}, titleKey: ${JSON.stringify(titleKey)}, size: 'medium', Widget: Page }`
    ).join(',')}] as const;`;
}

function contracts(...names) {
  const declarations = names.map(name =>
    `{ name: ${JSON.stringify(name)}, input: z.null(), output: z.tuple([]),
       permission: '${name.split('.')[0]}.read', risk: 'read' }`);
  return `import { z } from 'zod'; export default [${declarations.join(',')}]`;
}

async function fixture(root, changes) {
  const files = {};
  for (const id of ['alpha', 'beta']) {
    Object.assign(files, {
      [`${id}/manifest.ts`]: manifest(id),
      [`${id}/contracts.ts`]: contracts(`${id}.list`),
      [`${id}/core.ts`]: `export default { '${id}.list': () => [] }`,
      [`${id}/ui.ts`]: 'export default function Page() { return null }',
    });
  }
  for (const [file, contents] of Object.entries({ ...files, ...changes })) {
    if (contents === null) continue;
    const destination = path.join(root, 'src', 'modules', file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
}
