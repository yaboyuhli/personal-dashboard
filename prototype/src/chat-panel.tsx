import { useEffect, useState } from 'react';
import { providers, type ChatProvider, type ChatStatus } from './bridge';

export function ChatPanel() {
  const [status, setStatus] = useState<ChatStatus>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const dashboard = window.dashboard;
  const provider = status?.provider ?? 'ChatGPT';

  useEffect(() => {
    const poll = () => void dashboard.chatStatus().then(setStatus);
    poll();
    const timer = setInterval(poll, 100);
    return () => clearInterval(timer);
  }, [dashboard]);

  async function run(action: () => Promise<string | undefined>) {
    setBusy(true);
    setNotice(undefined);
    try {
      setNotice(await action());
      setStatus(await dashboard.chatStatus());
    } catch { setNotice('Chat operation failed.'); }
    finally { setBusy(false); }
  }

  return <section aria-label={provider}>
    <label>Provider <select value={provider} disabled={busy || status?.turn?.running} onChange={event => {
      const next = event.target.value as ChatProvider;
      setDraft('');
      void run(() => dashboard.chatProvider(next));
    }}>
      {providers.map(name => <option key={name}>{name}</option>)}
    </select></label>
    <h2>{provider}</h2>
    {provider === 'ChatGPT' && <>
      {status?.signedIn && status.account && <p>Signed in as {status.account}</p>}
      {status?.plan && <p>Using ChatGPT plan <button onClick={() => {
        void dashboard.chatUsage().catch(() => setNotice('Could not open ChatGPT usage settings.'));
      }}>Manage usage</button></p>}
      <button data-oai-siwc-button disabled={busy} onClick={() => void run(() => dashboard.chatSignIn(false))}>
        Continue with ChatGPT
      </button>
      {status?.signedIn && !status.plan && <button disabled={busy}
        onClick={() => void run(() => dashboard.chatSignIn(true))}>Enable ChatGPT plan usage</button>}
      <button disabled={busy || !status?.signedIn} onClick={() => void run(dashboard.chatSignOut)}>Sign out</button>
    </>}
    <form onSubmit={event => {
      event.preventDefault();
      if (!draft.trim() || busy) return;
      const prompt = draft;
      setDraft('');
      void run(() => dashboard.chatSend(prompt));
    }}>
      <label>Message <textarea maxLength={8000} value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <button disabled={busy || !draft.trim()}>Send</button>
      <button type="button" disabled={!status?.turn?.running} onClick={() => void dashboard.chatCancel()}>Cancel</button>
    </form>
    <pre aria-label={provider + ' reply'} style={{ whiteSpace: 'pre-wrap' }}>{status?.turn?.text}</pre>
    <p role="status">{notice ?? status?.turn?.error ?? status?.message}</p>
  </section>;
}
