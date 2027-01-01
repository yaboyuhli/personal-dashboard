export type ChatCode =
  | 'CHAT_BUSY' | 'CHAT_CANCELLED' | 'CHAT_TIMEOUT' | 'CHAT_UNREACHABLE' | 'CHAT_FAILED'
  | 'CHAT_UNAVAILABLE' | 'CHAT_MESSAGE_INVALID' | 'CHAT_HISTORY_LIMIT' | 'CHAT_TOOL_LIMIT'
  | 'CHAT_USAGE_LIMIT' | 'CHAT_PLAN_REQUIRED' | 'CHAT_SIGN_IN_REQUIRED' | 'CHAT_SIGN_IN_FAILED'
  | 'CHAT_SIGN_IN_DECLINED' | 'CHAT_WRONG_ACCOUNT' | 'CHAT_REFRESH_FAILED'
  | 'CHAT_STORAGE_FAILED' | 'CHAT_REVOCATION_UNCONFIRMED' | 'CHAT_NO_MODEL' | 'CHAT_REQUEST_REFUSED';

export type ChatStatus = {
  signedIn: boolean;
  allowed: boolean;
  persistent: boolean;
  reconnect: boolean;
};

export type ChatReply = { conversationId: string; replyId: string };

export type ChatUpdate =
  | { state: 'started' | 'completed' | 'cancelled' }
  | { state: 'delta'; text: string }
  | { state: 'failed'; code: ChatCode };

export type ChatEvent = ChatReply & ChatUpdate;

export type ChatSessionStatus = ChatStatus & {
  conversationId: string;
  replyId: string | null;
  accountBusy: boolean;
};
