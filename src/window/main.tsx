import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { modules } from '../generated/window.ts';
import type { ActiveProfile, CallResult, PendingApproval, Permission, ProfileList } from '../shared/bridge.ts';
import en from './en.ts';
import './shell.css';

document.title = en.title;

function ApprovalDialog({ approval, decide }: {
  approval: PendingApproval;
  decide: (approve: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const refuse = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    refuse.current?.focus();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="approval-heading" onCancel={event => {
      event.preventDefault();
      decide(false);
    }}>
      <h2 id="approval-heading">{en.approval}</h2>
      <p>{approval.label}</p>
      <p>{en.risk} · {en.risks[approval.risk]}</p>
      <pre tabIndex={0}>{JSON.stringify(approval.input, null, 2)}</pre>
      <button ref={refuse} onClick={() => decide(false)}>{en.refuse}</button>{' '}
      <button onClick={() => decide(true)}>{en.approve}</button>
    </dialog>
  );
}

function Access({ token, onApprove }: { token: string; onApprove: () => void }) {
  const bridge = window.dashboard;
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const deciding = useRef(false);

  useEffect(() => {
    let live = true;
    let request = 0;
    async function refreshApproval() {
      const version = ++request;
      const result = await bridge.pendingApproval(token);
      if (live && version === request && result.ok) setApproval(result.value);
    }
    const unsubscribe = bridge.onApprovalChanged(() => void refreshApproval());
    void refreshApproval();
    void bridge.listPermissions(token).then(result => {
      if (!live) return;
      if (result.ok) setPermissions(result.value);
      else setError(en.permissionError);
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [bridge, token]);

  async function grant(name: string, granted: boolean) {
    setSaving(true);
    setError('');
    const result = await bridge.setPermission(token, name, granted);
    if (result.ok) {
      setPermissions(previous => previous.map(permission =>
        permission.name === name ? { ...permission, granted } : permission));
    } else {
      setError(en.permissionError);
    }
    setSaving(false);
  }

  async function decide(id: string, approve: boolean) {
    if (deciding.current) return;
    deciding.current = true;
    setError('');
    const result = await bridge.decideApproval(token, id, approve);
    deciding.current = false;
    if (!result.ok) setError(en.approvalError);
    else if (result.value && approve) onApprove();
  }

  return (
    <section aria-labelledby="permissions-heading">
      <h2 id="permissions-heading">{en.permissions}</h2>
      {permissions.map(({ name, label, granted }) => (
        <div key={name}>
          <label>
            <input type="checkbox" checked={granted} disabled={saving}
              onChange={event => void grant(name, event.target.checked)} /> {label}
          </label>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      {approval && <ApprovalDialog key={approval.id} approval={approval}
        decide={approve => void decide(approval.id, approve)} />}
    </section>
  );
}

function Workspace({ token }: { token: string }) {
  const [selected, select] = useState<string | undefined>(modules[0]?.manifest.id);
  const [revision, setRevision] = useState(0);
  const Page = modules.find(({ manifest }) => manifest.id === selected)?.Page;

  return (
    <>
      <nav aria-label={en.navigation}>
        <ul>
          {modules.map(({ manifest }) => (
            <li key={manifest.id}>
              <button
                type="button"
                aria-current={selected === manifest.id ? 'page' : undefined}
                onClick={() => select(manifest.id)}
              >
                {manifest.translations.en.navigation}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main>
        {Page && <Page key={revision} token={token} />}
        <Access token={token} onApprove={() => setRevision(previous => previous + 1)} />
      </main>
    </>
  );
}

function Shell() {
  const [list, setList] = useState<ProfileList | null>(null);
  const [busy, setBusy] = useState(true);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const bridge = window.dashboard;

  async function refresh() {
    const result = await bridge.listProfiles();
    if (result.ok) setList(result.value);
    else setError(en.errors[result.code]);
    return result;
  }

  useEffect(() => {
    async function start() {
      const result = await refresh();
      if (result.ok && !result.value.active && result.value.last) {
        const opened = await bridge.switchProfile(null, result.value.last);
        if (!opened.ok) setError(en.errors[opened.code]);
        await refresh();
      }
      setBusy(false);
    }
    void start();
  }, []);

  async function activate(action: () => Promise<CallResult<ActiveProfile>>) {
    setBusy(true);
    setError('');
    const result = await action();
    if (result.ok) setName('');
    else setError(en.errors[result.code]);
    await refresh();
    setBusy(false);
  }

  const active = list?.active;
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void activate(() => bridge.createProfile(active?.token ?? null, name));
  }

  return (
    <>
      <aside aria-label={en.profiles}>
        {list && (
          <>
            <h2>{active ? en.profiles : list.profiles.length ? en.choose : en.first}</h2>
            {list.profiles.length > 0 && (
              <ul>
                {list.profiles.map(profile => (
                  <li key={profile.id}>
                    <button
                      type="button"
                      disabled={busy || profile.name === null || active?.id === profile.id}
                      aria-current={active?.id === profile.id ? 'true' : undefined}
                      onClick={() => void activate(() => bridge.switchProfile(active?.token ?? null, profile.id))}
                    >
                      {profile.name ?? en.unavailable}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={create}>
              <label>{en.name} <input required value={name} onChange={event => setName(event.target.value)} /></label>
              <button disabled={busy}>{en.add}</button>
            </form>
          </>
        )}
        {busy && <p role="status">{en.loading}</p>}
        {error && <p role="alert">{error}</p>}
      </aside>
      {!busy && active && <Workspace key={active.token} token={active.token} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Shell />);
