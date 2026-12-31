import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import ts from 'typescript';

const directories = (await readdir('src/modules', { withFileTypes: true }))
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
const ids = new Set();
for (const directory of directories) {
  const folder = 'src/modules/' + directory;
  for (const file of await readdir(folder)) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, await readFile(folder + '/' + file, 'utf8'),
      ts.ScriptTarget.Latest, true);
    function visit(node) {
      const specifier = node.moduleSpecifier;
      if (specifier) {
        const name = specifier.text;
        const shared = ['./manifest', './contracts', '../../module-types', 'zod'];
        const allowed = file === 'ui.ts' || file.endsWith('.tsx')
          ? [...shared, './page', 'react']
          : shared;
        if (!allowed.includes(name)) throw new Error(folder + '/' + file + ': forbidden import ' + name);
      }
      if (ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node) ||
          (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            node.expression.getText(source) === 'require'))) {
        throw new Error(folder + '/' + file + ': forbidden import form');
      }
      if (file === 'manifest.ts' && ts.isPropertyAssignment(node) && node.name.getText(source) === 'id') {
        const id = node.initializer.text;
        if (ids.has(id) || id !== directory) throw new Error('Invalid or duplicate module id: ' + id);
        ids.add(id);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  if (!ids.has(directory)) throw new Error('Missing module id: ' + directory);
}

await mkdir('src/generated', { recursive: true });
for (const side of ['ui', 'core']) {
  const imports = directories.map((id, index) =>
    "import module" + index + " from '../modules/" + id + "/" + side + "';");
  await writeFile('src/generated/' + side + '.ts',
    imports.join('\n') + '\nexport default [' +
    directories.map((_, index) => 'module' + index).join(', ') + '];\n');
}
