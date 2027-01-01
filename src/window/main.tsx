import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { modules } from '../generated/window.ts';
import type { ActiveProfile, CallResult, ProfileList } from '../shared/bridge.ts';
import en from './en.ts';
import './shell.css';

document.title = en.title;

function Workspace({ token }: { token: string }) {
  const [selected, select] = useState<string | undefined>(modules[0]?.manifest.id);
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
      <main>{Page && <Page token={token} />}</main>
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
