import en from './en.ts';

export default {
  id: 'playground',
  navigation: 5,
  icon: 'sparkles' as const,
  permissions: {
    'playground.build': 'permissionBuild',
    'playground.read': 'permissionRead',
    'playground.write': 'permissionWrite',
  },
  translations: { en },
};
