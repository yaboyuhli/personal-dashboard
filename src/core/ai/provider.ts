import type { gateway } from '../gateway.ts';
import type { ChatCode, ChatStatus } from '../../shared/chat.ts';

export interface Provider {
  status(): Promise<ChatStatus>;
  signIn(consent: boolean): Promise<void>;
  signOut(): Promise<void>;
  send(message: string, delta: (text: string) => void): Promise<void>;
  cancel(): void;
  reset(): void;
}

export class ChatError extends Error {
  readonly code: ChatCode;

  constructor(code: ChatCode) {
    super(code);
    this.code = code;
  }
}

type Gateway = ReturnType<typeof gateway>;

export type ChatTools = Pick<Gateway, 'call'> & {
  tools(): (ReturnType<Gateway['tools']>[number] & { description: string })[];
  instructions(): string;
  watchApproval(listener: (waiting: boolean) => void): () => void;
};
