export const callChannel = 'dashboard:call';

export type CallResult =
  | { ok: true; value: unknown }
  | { ok: false; code: 'FORBIDDEN' | 'UNKNOWN_OPERATION' | 'INVALID_INPUT' | 'FAILED' };

export interface Dashboard {
  call(operation: string, input: unknown): Promise<CallResult>;
}

declare global {
  interface Window {
    dashboard: Dashboard;
  }
}
