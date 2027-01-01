import { isBuiltin } from 'node:module';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { z } from 'zod';
import { manifestSchema, operationsSchema } from '../src/shared/modules.ts';

const project = fileURLToPath(new URL('../', import.meta.url));
const sourceExtension = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const entries = ['manifest', 'contracts', 'ui', 'core'];

function fail(file, reason) {
  throw new Error(`${file}: ${reason}`);
}

async function sourceFiles(directory) {
  const children = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return (await Promise.all(children.map(child => {
    const file = path.join(directory, child.name);
    if (child.isDirectory()) return sourceFiles(file);
    return sourceExtension.test(file) ? [file] : [];
  }))).flat().sort();
}

function readImports(file) {
  const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest, true);
  const imports = [];
  function add(node) {
    if (!node || !ts.isStringLiteralLike(node)) {
      fail(file, 'import or require must use a string literal');
    }
    imports.push(node.text);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
      add(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      add(node.expression);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal);
    } else if (ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return imports;
}

function checkImports(root, modules, files) {
  const src = path.join(root, 'src');
  const roles = new Map(modules.flatMap(module => entries.map(entry => [module[entry], entry])));
  const imports = new Map(files.map(file => [file, readImports(file)]));
  const options = { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext };
  const moduleOf = file => {
    const [directory, id] = path.relative(src, file).split(path.sep);
    return directory === 'modules' ? id : undefined;
  };
  const under = (file, directory) => file.startsWith(path.join(src, directory) + path.sep);

  for (const start of files) {
    const role = roles.get(start) ?? (under(start, 'window') ? 'window' : undefined);
    const owner = moduleOf(start);
    const seen = new Set();
    function walk(file) {
      if (seen.has(file)) return;
      seen.add(file);
      for (const specifier of imports.get(file) ?? []) {
        const resolved = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule;
        const target = resolved
          ? path.normalize(resolved.resolvedFileName)
          : specifier.startsWith('.') ? path.resolve(path.dirname(file), specifier) : specifier;
        const targetModule = moduleOf(target);
        const targetRole = roles.get(target);
        const react = /^(react|react-dom)(\/|$)/.test(specifier);
        const native = isBuiltin(specifier) || specifier.startsWith('node:') ||
          specifier === 'electron' || specifier.startsWith('electron/');
        if (owner && targetModule && owner !== targetModule) {
          fail(file, `module imports another module: ${specifier}`);
        }
        if (owner && under(target, 'generated')) {
          fail(file, `module cannot import a generated registry: ${specifier}`);
        }
        if ((role === 'ui' || role === 'window') &&
            (targetRole === 'core' || under(target, 'core') || target === path.join(src, 'generated', 'core.ts'))) {
          fail(file, `${role} cannot import core: ${specifier}`);
        }
        if (role === 'ui' && native) fail(file, `ui cannot import Node or Electron: ${specifier}`);
        if (role === 'core' && (targetRole === 'ui' || under(target, 'window') || react)) {
          fail(file, `core cannot import ui or React: ${specifier}`);
        }
        if ((role === 'manifest' || role === 'contracts') &&
            (targetRole === 'ui' || targetRole === 'core' || under(target, 'window') ||
              under(target, 'core') || under(target, 'generated') || react || native)) {
          fail(file, `${role} cannot import ui or core: ${specifier}`);
        }
        walk(target);
      }
    }
    walk(start);
  }
}

async function readEntry(file) {
  return import(pathToFileURL(file).href).catch(error => fail(file, error.message));
}

function validate(schema, value, file) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const reason = result.error.issues.map(issue =>
      `${issue.path.join('.') || 'default export'}: ${issue.message}`).join('; ');
    fail(file, reason);
  }
  return result.data;
}

export async function checkModules(root = project) {
  root = path.resolve(root);
  const directory = path.join(root, 'src', 'modules');
  const folders = (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const modules = [];
  for (const folder of folders) {
    const module = { folder };
    for (const entry of entries) {
      const base = path.join(directory, folder, entry);
      const candidates = entry === 'ui' ? [`${base}.ts`, `${base}.tsx`] : [`${base}.ts`];
      const matches = [];
      for (const file of candidates) {
        if ((await stat(file).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        }))?.isFile()) matches.push(file);
      }
      if (matches.length !== 1) fail(base, `expected exactly one of ${candidates.map(file => path.basename(file)).join(', ')}`);
      module[entry] = matches[0];
    }
    modules.push(module);
  }

  const files = await sourceFiles(path.join(root, 'src'));
  checkImports(root, modules, files.filter(file =>
    !file.startsWith(path.join(root, 'src', 'generated') + path.sep)));

  const ids = new Set();
  for (const module of modules) {
    const manifest = validate(manifestSchema, (await readEntry(module.manifest)).default, module.manifest);
    if (manifest.id === 'core') fail(module.manifest, 'reserved module id: core');
    if (ids.has(manifest.id)) fail(module.manifest, `duplicate module id: ${manifest.id}`);
    ids.add(manifest.id);
    module.data = manifest;
  }

  const names = new Set();
  const toolNames = new Set();
  for (const module of modules) {
    const manifest = module.data;
    const { id } = manifest;
    if (module.folder !== id) {
      fail(module.manifest, `folder name ${module.folder} differs from module id ${id}`);
    }
    if (!manifest.translations.en.navigation) fail(module.manifest, 'missing en navigation text');
    for (const [permission, label] of Object.entries(manifest.permissions)) {
      if (!permission.startsWith(`${id}.`) || !permission.slice(id.length + 1).trim()) {
        fail(module.manifest, `permission must use the ${id}. prefix and a name: ${permission}`);
      }
      if (!Object.hasOwn(manifest.translations.en, label)) {
        fail(module.manifest, `missing English label for permission: ${permission}`);
      }
    }

    const { migrations } = await readEntry(module.core);
    validate(z.array(z.string()).optional(), migrations, module.core);
    const operations = validate(operationsSchema, (await readEntry(module.contracts)).default, module.contracts);
    for (const { name, permission } of operations) {
      if (names.has(name)) fail(module.contracts, `duplicate operation name: ${name}`);
      names.add(name);
      if (!name.startsWith(`${id}.`) || name.length <= id.length + 1) {
        fail(module.contracts, `operation must use the ${id}. prefix and a name: ${name}`);
      }
      if (!Object.hasOwn(manifest.permissions, permission)) {
        fail(module.contracts, `operation ${name} uses undeclared permission: ${permission}`);
      }
      const tool = name.replaceAll('.', '_');
      if (!/^[A-Za-z0-9_-]{1,48}$/.test(tool)) fail(module.contracts, `invalid AI tool name: ${tool}`);
      if (toolNames.has(tool)) fail(module.contracts, `AI tool name collision: ${tool}`);
      toolNames.add(tool);
      if (!Object.hasOwn(manifest.translations.en, name)) {
        fail(module.contracts, `missing English label for operation: ${name}`);
      }
    }
  }
  return modules;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await checkModules(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
