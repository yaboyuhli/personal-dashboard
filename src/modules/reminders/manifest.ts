import en from './en.ts';

export default {
  id: 'reminders',
  navigation: 2,
  icon: 'bell' as const,
  permissions: { 'reminders.read': 'permissionRead', 'reminders.write': 'permissionWrite' },
  translations: { en: { ...en, sourceName: 'Your reminders' } },
};
