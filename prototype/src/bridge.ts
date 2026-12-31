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

export interface Dashboard {
  snapshot(): Promise<Snapshot>;
  search(query: string): Promise<string[]>;
  grant(permission: string, granted: boolean): Promise<void>;
  decide(id: string, approved: boolean): Promise<boolean>;
}

declare global {
  interface Window { dashboard: Dashboard }
}
