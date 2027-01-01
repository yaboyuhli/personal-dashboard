import en from './en.ts';

export default {
  id: 'tasks',
  navigation: 0,
  icon: 'list-check' as const,
  permissions: { 'tasks.read': 'permissionRead', 'tasks.write': 'permissionWrite' },
  translations: { en: { ...en, sourceName: 'Your tasks' } },
};
