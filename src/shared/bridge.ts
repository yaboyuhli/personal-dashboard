import type { ChatCode, ChatEvent, ChatReply, ChatSessionStatus } from './chat.ts';
import type { CalendarRange, CalendarResults } from './calendar.ts';
import type { DueResults } from './notifications.ts';
import type { SearchResults } from './search.ts';
import type { UpdateStatus } from './updates.ts';
import type { AssistantSettings } from './assistant.ts';
import type { Theme, ThemeCollection } from './themes.ts';
import type { ProfilePreferences } from './profile-preferences.ts';
import type { WordSourceAction, WordSourceResult } from './word-sources.ts';
import type { WelcomeSettings } from './welcome-day.ts';
import type { HomeLayout } from './home-layout.ts';

export const chatChannels = {
  status: 'dashboard:chat:status',
  signIn: 'dashboard:chat:sign-in',
  signOut: 'dashboard:chat:sign-out',
  send: 'dashboard:chat:send',
  cancel: 'dashboard:chat:cancel',
  reset: 'dashboard:chat:new-conversation',
  event: 'dashboard:chat:event',
} as const;

export const callChannel = 'dashboard:call';
export const calendarChannel = 'dashboard:calendar';
export const dueChannel = 'dashboard:due';
export const sourcesChannel = 'dashboard:sources';
export const searchChannel = 'dashboard:search';
export const profileChannels = {
  list: 'dashboard:profiles:list',
  create: 'dashboard:profiles:create',
  switch: 'dashboard:profiles:switch',
} as const;

export const approvalChanged = 'dashboard:approval-changed';
export const dataChanged = 'dashboard:data-changed';
export const welcomeSettingsChannels = {
  read: 'dashboard:welcome-settings:read',
  save: 'dashboard:welcome-settings:save',
} as const;
export const wordSourceChannel = 'dashboard:word-sources';
export const welcomeChannel = 'dashboard:welcome';
export const homeLayoutChannels = {
  read: 'dashboard:home-layout:read',
  save: 'dashboard:home-layout:save',
} as const;
export const updateChannels = {
  start: 'updates:start', check: 'updates:check', automatic: 'updates:automatic', open: 'updates:open',
} as const;
export const assistantChannels = { read: 'assistant:read', save: 'assistant:save' } as const;
export const themeChannels = { read: 'themes:read', save: 'themes:save', draft: 'themes:draft', decide: 'themes:decide' } as const;

export const preferenceChannels = {
  read: 'dashboard:preferences:read',
  save: 'dashboard:preferences:save',
} as const;
export const unsavedChannel = 'dashboard:unsaved';
export const titleBarChannel = 'dashboard:title-bar';
export const menuCommandChannel = 'dashboard:menu';
export const menuCommands = [
  'close',
  'exit',
  'undo',
  'redo',
  'cut',
  'copy',
  'paste',
  'selectAll',
  'zoomIn',
  'zoomOut',
  'resetZoom',
  'toggleFullscreen',
  'minimize',
  'toggleMaximize',
] as const;
export type MenuCommand = typeof menuCommands[number];
export const accessChannels = {
  list: 'dashboard:permissions:list',
  set: 'dashboard:permissions:set',
  pending: 'dashboard:approval:pending',
  decide: 'dashboard:approval:decide',
} as const;

export type Permission = { name: string; label: string; granted: boolean };
export type PendingApproval = {
  operation: string;
  id: string;
  label: string;
  risk: 'write' | 'external';
  input: unknown;
};

export type ErrorCode = ChatCode | 'FORBIDDEN' | 'UNKNOWN_OPERATION' | 'INVALID_INPUT' | 'FAILED' |
  'PROFILE_CHANGED' | 'PROFILE_UNAVAILABLE' | 'NEWER_DATA' |
  'DAMAGED_DATA' | 'BACKUP_FAILED' | 'UPGRADE_FAILED' | 'RESTORE_FAILED';

export type CallResult<T = unknown> = { ok: true; value: T } | { ok: false; code: ErrorCode };
export type Profile = { id: string; name: string | null };
export type ActiveProfile = { id: string; token: string };
export type ProfileList = { profiles: Profile[]; active: ActiveProfile | null; last: string | null };

export interface Dashboard {
  chatStatus(token: string): Promise<CallResult<ChatSessionStatus>>;
  chatSignIn(token: string, consent: boolean): Promise<CallResult<null>>;
  chatSignOut(token: string): Promise<CallResult<null>>;
  chatSend(token: string, message: string): Promise<CallResult<ChatReply>>;
  chatCancel(token: string): Promise<CallResult<null>>;
  chatNewConversation(token: string): Promise<CallResult<string>>;
  onChatEvent(listener: (event: ChatEvent) => void): () => void;
  calendar(token: string, range: CalendarRange): Promise<CallResult<CalendarResults>>;
  due(token: string): Promise<CallResult<DueResults>>;
  sources(token: string, ids: string[]): Promise<CallResult<import('./sources.ts').SourceResult[]>>;
  search(token: string, query: string): Promise<CallResult<SearchResults>>;
  call(token: string, operation: string, input: unknown): Promise<CallResult>;
  listPermissions(token: string): Promise<CallResult<Permission[]>>;
  setPermission(token: string, name: string, granted: boolean): Promise<CallResult<null>>;
  pendingApproval(token: string): Promise<CallResult<PendingApproval | null>>;
  decideApproval(token: string, id: string, approve: boolean): Promise<CallResult<boolean>>;
  onApprovalChanged(listener: () => void): () => void;
  onDataChanged(listener: (moduleId: string) => void): () => void;
  readWelcomeSettings(token: string): Promise<CallResult<WelcomeSettings>>;
  saveWelcomeSettings(token: string, settings: WelcomeSettings): Promise<CallResult<null>>;
  wordSource(token: string, action: WordSourceAction): Promise<CallResult<WordSourceResult>>;
  welcome(token: string): Promise<CallResult<{ show: boolean; wordIndex: number }>>;
  readHomeLayout(token: string): Promise<CallResult<HomeLayout>>;
  saveHomeLayout(token: string, layout: HomeLayout): Promise<CallResult<null>>;
  readThemes(token: string): Promise<CallResult<ThemeCollection>>;
  saveThemes(token: string, themes: ThemeCollection): Promise<CallResult<null>>;
  updatesAtStart(): Promise<CallResult<UpdateStatus>>;
  checkForUpdates(): Promise<CallResult<UpdateStatus>>;
  setAutomaticUpdateCheck(automatic: boolean): Promise<CallResult<UpdateStatus>>;
  openUpdatePage(): Promise<CallResult<null>>;
  readAssistant(token: string): Promise<CallResult<AssistantSettings>>;
  saveAssistant(token: string, settings: AssistantSettings): Promise<CallResult<AssistantSettings>>;
  readThemeDraft(token: string): Promise<CallResult<Theme | null>>;
  decideThemeDraft(token: string, seen: Theme, keep: boolean): Promise<CallResult<ThemeCollection>>;
  readPreferences(token: string): Promise<CallResult<ProfilePreferences>>;
  savePreferences(token: string, preferences: ProfilePreferences): Promise<CallResult<null>>;
  setUnsaved(token: string, dirty: boolean): Promise<CallResult>;
  setTitleBarColor(symbolColor: string): Promise<CallResult<null>>;
  menuCommand(command: MenuCommand): Promise<CallResult<null>>;
  listProfiles(): Promise<CallResult<ProfileList>>;
  createProfile(token: string | null, name: string, preferences: ProfilePreferences): Promise<CallResult<ActiveProfile>>;
  switchProfile(token: string | null, id: string): Promise<CallResult<ActiveProfile>>;
}

declare global {
  interface Window {
    dashboard: Dashboard;
  }
}
