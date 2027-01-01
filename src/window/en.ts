import type { ErrorCode } from '../shared/bridge.ts';

const errors: Record<ErrorCode, string> = {
  FORBIDDEN: 'This action is unavailable.',
  UNKNOWN_OPERATION: 'This action is unavailable.',
  INVALID_INPUT: 'Choose a listed profile or enter a name between 1 and 60 characters.',
  FAILED: 'The profile action could not be completed.',
  PROFILE_CHANGED: 'The active profile changed. Choose a profile to continue.',
  PROFILE_UNAVAILABLE: 'This profile could not be opened.',
  DAMAGED_DATA: 'The profile database could not be read. Your data was kept.',
  BACKUP_FAILED: 'The backup could not be completed. Your data was kept.',
  UPGRADE_FAILED: 'The upgrade could not be completed. Your previous data was restored and kept.',
  RESTORE_FAILED: 'The previous data could not be restored. The remaining profile files were kept.',
  NEWER_DATA: 'This profile was used with a newer version of Personal Dashboard.',
};

export default {
  title: 'Personal Dashboard',
  permissions: 'Permissions',
  permissionError: 'The permission could not be updated.',
  approval: 'Approval required',
  risk: 'Risk',
  risks: { write: 'Write', external: 'External' },
  approve: 'Approve',
  refuse: 'Refuse',
  approvalError: 'The approval could not be completed.',
  navigation: 'Main navigation',
  home: 'Home',
  settings: 'Settings',
  profiles: 'Profiles',
  choose: 'Choose a profile',
  first: 'Create your first profile',
  name: 'Profile name',
  add: 'Create profile',
  loading: 'Loading profiles…',
  unavailable: 'Unavailable profile',
  errors,
};
