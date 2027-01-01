export interface Approval {
  id: string;
  name: string;
  args: unknown;
}

export interface Snapshot {
  approvals: Approval[];
  permissions: { name: string; granted: boolean }[];
  pages: Record<string, unknown>;
  briefing: string[];
}

export interface ChatTurn {
  text: string;
  running: boolean;
  error?: string;
}

export const providers = ['ChatGPT', 'Gemini', 'Claude'] as const;
export type ChatProvider = typeof providers[number];

export interface ChatStatus {
  provider: ChatProvider;
  signedIn?: boolean;
  plan?: boolean;
  account?: string;
  message?: string;
  turn?: ChatTurn;
}

export interface Dashboard {
  chatProvider(provider: ChatProvider): Promise<string | undefined>;
  chatStatus(): Promise<ChatStatus>;
  chatSignIn(consent: boolean): Promise<string | undefined>;
  chatSignOut(): Promise<string | undefined>;
  chatSend(message: string): Promise<string | undefined>;
  chatUsage(): Promise<void>;
  chatCancel(): Promise<void>;
  snapshot(): Promise<Snapshot>;
  search(query: string): Promise<string[]>;
  grant(permission: string, granted: boolean): Promise<void>;
  decide(id: string, approved: boolean): Promise<boolean>;
}

declare global {
  interface Window { dashboard: Dashboard }
}
