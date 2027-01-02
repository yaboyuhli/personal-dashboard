import { isBuiltin } from 'node:module';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { z } from 'zod';
import { sourceField } from '../src/shared/sources.ts';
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

function checkWindowExports(file, { id, translations }, ids) {
  // Read metadata without executing renderer code or importing TSX.
  const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest, true);
  const couldExportMetadata = source.statements.some(node => ts.isExportDeclaration(node) ||
    node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
    (ts.isVariableStatement(node) || ['widgets', 'calendarActions'].includes(node.name?.getText(source))));
  if (!couldExportMetadata) return;

  const program = ts.createProgram([file], {
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve, noLib: true, types: [],
  });
  const checker = program.getTypeChecker();
  const entry = checker.getSymbolAtLocation(program.getSourceFile(file));
  const exports = entry ? checker.getExportsOfModule(entry) : [];
  const actions = exports.find(symbol => symbol.name === 'calendarActions');
  if (actions) {
    const type = checker.getTypeOfSymbolAtLocation(actions, source);
    if (!(type.flags & ts.TypeFlags.Object) || type.getCallSignatures().length || checker.getPropertiesOfType(type).some(property =>
      !['add', 'move', 'complete', 'reopen'].includes(property.name) ||
      !checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(property, source)).getCallSignatures().length)) {
      fail(file, 'calendarActions must export calendar action functions');
    }
  }
  const exported = exports.find(symbol => symbol.name === 'widgets');
  if (!exported) return;
  const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
  const declaration = symbol.valueDeclaration;
  let list = declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
  while (list && (ts.isSatisfiesExpression(list) || ts.isAsExpression(list) || ts.isParenthesizedExpression(list))) {
    list = list.expression;
  }
  if (!list || !ts.isArrayLiteralExpression(list)) fail(file, 'widgets must be an exported array literal');
  for (const widget of list.elements) {
    if (!ts.isObjectLiteralExpression(widget)) fail(file, 'widget must be an object literal');
    if (widget.properties.some(property => ts.isSpreadAssignment(property) ||
        property.name && ts.isComputedPropertyName(property.name))) {
      fail(file, 'widget properties must be declared directly');
    }
    const field = name => {
      const property = widget.properties.find(property => ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === name);
      const value = property?.initializer;
      if (!value || !ts.isStringLiteralLike(value)) fail(file, `widget ${name} must be a string literal`);
      return value.text;
    };
    const widgetId = field('id');
    const title = field('titleKey');
    if (!widgetId.startsWith(id + '.') || !widgetId.slice(id.length + 1).trim()) {
      fail(file, `widget must use the ${id}. prefix and a name: ${widgetId}`);
    }
    if (ids.has(widgetId)) fail(file, `duplicate widget id: ${widgetId}`);
    ids.add(widgetId);
    if (!Object.hasOwn(translations.en, title) || !translations.en[title].trim()) {
      fail(file, `missing English title for widget: ${widgetId}`);
    }
  }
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
  const widgetIds = new Set();
  for (const module of modules) {
    const manifest = module.data;
    const { id } = manifest;
    if (module.folder !== id) {
      fail(module.manifest, `folder name ${module.folder} differs from module id ${id}`);
    }
    if (!manifest.translations.en.navigation) fail(module.manifest, 'missing en navigation text');
    checkWindowExports(module.ui, manifest, widgetIds);
    for (const [permission, label] of Object.entries(manifest.permissions)) {
      if (!permission.startsWith(`${id}.`) || !permission.slice(id.length + 1).trim()) {
        fail(module.manifest, `permission must use the ${id}. prefix and a name: ${permission}`);
      }
      if (!Object.hasOwn(manifest.translations.en, label)) {
        fail(module.manifest, `missing English label for permission: ${permission}`);
      }
    }

    const { migrations, notifications, calendar, source } = await readEntry(module.core);
    validate(z.array(z.string()).optional(), migrations, module.core);
    const operations = validate(operationsSchema, (await readEntry(module.contracts)).default, module.contracts);
    if (calendar !== undefined && typeof calendar !== 'function') {
      fail(module.core, 'calendar must be a range read function');
    }
    if (source !== undefined) {
      validate(z.strictObject({
        name: z.string().refine(key => Object.hasOwn(manifest.translations.en, key)),
        fields: z.array(sourceField).min(1).max(12).refine(fields => new Set(fields.map(item => item.id)).size === fields.length),
        read: z.custom(value => typeof value === 'function'),
      }), source, module.core);
      module.sourceName = manifest.translations.en[source.name];
    }
    if (notifications !== undefined) {
      if (!operations.some(({ name, risk }) => name === notifications?.operation && risk === 'write')) {
        fail(module.core, `notifications operation must name a module write operation: ${notifications?.operation}`);
      }
      if (typeof notifications.list !== 'function' || typeof notifications.input !== 'function') {
        fail(module.core, 'notifications must provide list and input functions');
      }
    }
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
