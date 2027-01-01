export const callChannel = 'dashboard:call';
export const profileChannels = {
  list: 'dashboard:profiles:list',
  create: 'dashboard:profiles:create',
  switch: 'dashboard:profiles:switch',
} as const;

export type ErrorCode = 'FORBIDDEN' | 'UNKNOWN_OPERATION' | 'INVALID_INPUT' | 'FAILED' |
  'PROFILE_CHANGED' | 'PROFILE_UNAVAILABLE' | 'NEWER_DATA';

export type CallResult<T = unknown> = { ok: true; value: T } | { ok: false; code: ErrorCode };
export type Profile = { id: string; name: string | null };
export type ActiveProfile = { id: string; token: string };
export type ProfileList = { profiles: Profile[]; active: ActiveProfile | null; last: string | null };

export interface Dashboard {
  call(token: string, operation: string, input: unknown): Promise<CallResult>;
  listProfiles(): Promise<CallResult<ProfileList>>;
  createProfile(token: string | null, name: string): Promise<CallResult<ActiveProfile>>;
  switchProfile(token: string | null, id: string): Promise<CallResult<ActiveProfile>>;
}

declare global {
  interface Window {
    dashboard: Dashboard;
  }
}
