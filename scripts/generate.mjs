import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkModules } from './check-modules.mjs';

try {
  const modules = await checkModules();
  const directory = new URL('../src/generated/', import.meta.url);
  await mkdir(directory, { recursive: true });

  const imports = (entries) => modules.flatMap((module, index) =>
    entries.map(entry =>
      `import ${entry === 'core' || entry === 'ui' ? '* as ' : ''}${entry}${index} from '../modules/${module.folder}/${path.basename(module[entry])}';`
    )
  ).join('\n');

  await writeFile(new URL('window.ts', directory), `${imports(['manifest', 'ui'])}
import type { ComponentType } from 'react';
import type { CalendarActions } from '../shared/calendar.ts';
import type { IconName } from '../shared/icons.ts';
import type { LiveWidgetsResult, WidgetContribution } from '../window/widget.ts';

type PageProps = { token: string; itemId?: string; initialDue?: string };
const entries: { default: ComponentType<PageProps>; widgets?: readonly WidgetContribution[]; useWidgets?: (token: string) => LiveWidgetsResult; calendarAdd?: string; calendarActions?: CalendarActions }[] =
  [${modules.map((_, index) => `ui${index}`).join(', ')}];

export const modules: {
  manifest: { id: string; navigation: number; icon: IconName; translations: { en: Record<string, string> } };
  Page: ComponentType<PageProps>;
  widgets: readonly WidgetContribution[];
  useWidgets?: (token: string) => LiveWidgetsResult;
  calendarAdd?: string;
  calendarActions?: CalendarActions;
}[] = [
${modules.map((_, index) => `  { manifest: manifest${index}, Page: entries[${index}].default, widgets: entries[${index}].widgets ?? [], useWidgets: entries[${index}].useWidgets, calendarAdd: entries[${index}].calendarAdd, calendarActions: entries[${index}].calendarActions },`).join('\n')}
];
modules.sort((a, b) => a.manifest.navigation - b.manifest.navigation);
`);

  await writeFile(new URL('core.ts', directory), `${imports(['contracts', 'core'])}
import { register } from '../shared/modules.ts';
import type { Migrations } from '../core/profiles.ts';
import type { SourceContribution } from '../shared/sources.ts';
import type { CalendarContribution } from '../shared/calendar.ts';
import type { SearchContribution } from '../shared/search.ts';
import type { NotificationContribution } from '../shared/notifications.ts';

export const permissionLabels: ReadonlyMap<string, string> = new Map(${JSON.stringify(
  modules.flatMap(({ data }) => Object.entries(data.permissions)
    .map(([name, key]) => [name, data.translations.en[key]])),
)});
export const operationLabels: ReadonlyMap<string, string> = new Map(${JSON.stringify(
  modules.flatMap(({ data }) => Object.entries(data.translations.en)
    .filter(([name]) => name.startsWith(data.id + '.'))),
)});

const coreEntries: { default: unknown; migrations?: readonly string[]; search?: SearchContribution; notifications?: NotificationContribution; calendar?: CalendarContribution; source?: SourceContribution }[] =
  [${modules.map((_, index) => `core${index}`).join(', ')}];
const ids = [${modules.map(module => JSON.stringify(module.data.id)).join(', ')}];
export const searches = ids.flatMap((id, index) => {
  const search = coreEntries[index].search;
  return search ? [{ id, search }] : [];
});
export const notifications = ids.flatMap((id, index) => {
  const contribution = coreEntries[index].notifications;
  return contribution ? [{ id, contribution }] : [];
});
export const calendars = ids.flatMap((id, index) => {
  const contribution = coreEntries[index].calendar;
  return contribution ? [{ id, contribution }] : [];
});
const sourceNames: (string | null)[] = ${JSON.stringify(modules.map(module => module.sourceName ?? null))};
export const sources = ids.flatMap((id, index) => {
  const source = coreEntries[index].source;
  const name = sourceNames[index];
  return source && name ? [{ id, name, fields: source.fields, read: source.read }] : [];
});
export const migrations: Migrations[] = ids
  .map((id, index) => ({ id, migrations: coreEntries[index].migrations ?? [] }));

const entries = [
${modules.map((_, index) => `  ...register(${JSON.stringify(modules[index].data.id)}, contracts${index}, core${index}.default),`).join('\n')}
];

export const operations: Record<string, ReturnType<typeof register>[number]> =
  Object.fromEntries(entries.map(entry => [entry.name, entry]));
`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
