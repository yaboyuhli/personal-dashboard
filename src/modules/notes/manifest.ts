import en from './en.ts';

export default {
  id: 'notes',
  navigation: 1,
  icon: 'note' as const,
  permissions: { 'notes.read': 'permissionRead', 'notes.write': 'permissionWrite' },
  translations: { en: { ...en, sourceName: 'Your notes' } },
};
