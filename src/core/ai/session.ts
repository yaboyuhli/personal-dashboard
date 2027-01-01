import { randomUUID } from 'node:crypto';
import type { ChatEvent, ChatReply, ChatUpdate } from '../../shared/chat.ts';
import { ChatError, type Provider } from './provider.ts';

export function chatSession(provider: Provider, signal: AbortSignal, emit: (event: ChatEvent) => void) {
  let conversationId = randomUUID();
  let reply: ChatReply | null = null;
  let accountBusy = false;
  let cancelling = false;

  function publish(ids: ChatReply, event: ChatUpdate) {
    if (signal.aborted || reply !== ids) return;
    try { emit({ ...ids, ...event }); }
    catch { /* A window can close before receiving the event. */ }
  }

  async function account(action: () => Promise<void>) {
    if (reply || accountBusy) throw new ChatError('CHAT_BUSY');
    accountBusy = true;
    try {
      await action();
    } finally {
      conversationId = randomUUID();
      accountBusy = false;
    }
    return null;
  }

  function cancel() {
    provider.cancel();
    if (reply && !cancelling) {
      cancelling = true;
      publish(reply, { state: 'cancelled' });
    }
    return null;
  }

  return {
    async status() {
      const status = await provider.status();
      return { ...status, conversationId, replyId: reply?.replyId ?? null, accountBusy };
    },
    signIn: (consent: boolean) => account(() => provider.signIn(consent)),
    signOut: () => account(provider.signOut),
    send(message: string) {
      if (reply || accountBusy) throw new ChatError('CHAT_BUSY');
      const ids = { conversationId, replyId: randomUUID() };
      reply = ids;
      publish(ids, { state: 'started' });
      void provider.send(message, text => { if (!cancelling) publish(ids, { state: 'delta', text }); }).then(
        () => { if (!cancelling) publish(ids, { state: 'completed' }); },
        error => {
          if (cancelling) return;
          const code = error instanceof ChatError ? error.code : 'CHAT_FAILED';
          if (code === 'CHAT_CANCELLED') publish(ids, { state: 'cancelled' });
          else publish(ids, { state: 'failed', code });
        },
      ).finally(() => {
        reply = null;
        cancelling = false;
      });
      return ids;
    },
    cancel,
    reset() {
      if (accountBusy) throw new ChatError('CHAT_BUSY');
      cancel();
      provider.reset();
      conversationId = randomUUID();
      return conversationId;
    },
  };
}
