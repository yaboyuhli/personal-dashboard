import type { ErrorCode } from '../shared/bridge.ts';

const errors: Record<ErrorCode, string> = {
  FORBIDDEN: 'This action is unavailable.',
  UNKNOWN_OPERATION: 'This action is unavailable.',
  INVALID_INPUT: 'Choose a listed profile or enter a name between 1 and 60 characters.',
  FAILED: 'The profile action could not be completed.',
  PROFILE_CHANGED: 'The active profile changed. Choose a profile to continue.',
  PROFILE_UNAVAILABLE: 'This profile could not be opened.',
  NEWER_DATA: 'This profile was used with a newer version of Personal Dashboard.',
};

export default {
  title: 'Personal Dashboard',
  navigation: 'Modules',
  profiles: 'Profiles',
  choose: 'Choose a profile',
  first: 'Create your first profile',
  name: 'Profile name',
  add: 'Create profile',
  loading: 'Loading profiles…',
  unavailable: 'Unavailable profile',
  errors,
};
