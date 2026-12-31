import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatPanel } from './chat-panel';
import registry from './generated/ui';
import type { Snapshot } from './bridge';

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [current, setCurrent] = useState(registry[0]?.manifest.id as string);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<string[]>([]);
  useEffect(() => {
    const refresh = async () => setSnapshot(await window.dashboard.snapshot());
    void refresh();
    const interval = setInterval(refresh, 200);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!query.trim()) { setHits([]); return; }
    let cancelled = false;
    void window.dashboard.search(query).then(results => { if (!cancelled) setHits(results); });
    return () => { cancelled = true; };
  }, [query, snapshot]);

  const decide = async (id: string, approved: boolean) => {
    await window.dashboard.decide(id, approved);
    setSnapshot(await window.dashboard.snapshot());
  };
  const selected = registry.find(module => module.manifest.id === current);
  return <>
    <h1>Dashboard</h1>
    <ChatPanel />
    <nav>{registry.map(({ manifest }) =>
      <button key={manifest.id} onClick={() => setCurrent(manifest.id)}>{manifest.title}</button>)}</nav>
    {selected && <section aria-label={selected.manifest.title}>
      <h2>{selected.manifest.title}</h2>
      <selected.Page data={snapshot?.pages[current]} />
    </section>}
    <section aria-label="Search results">
      <label>Search <input maxLength={200} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <ul>{hits.map((hit, index) => <li key={index}>{hit}</li>)}</ul>
    </section>
    <section aria-label="Briefing">
      <h2>Briefing</h2>
      <ul>{snapshot?.briefing.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </section>
    <fieldset>
      <legend>AI permissions</legend>
      {snapshot?.permissions.map(({ name, granted }) => <label key={name}>
        <input type="checkbox" checked={granted} onChange={async event => {
          await window.dashboard.grant(name, event.target.checked);
          setSnapshot(await window.dashboard.snapshot());
        }} />{name}
      </label>)}
    </fieldset>
    {snapshot?.approvals.map(({ id, name, args }) => <section aria-label="Approval" key={id}>
      <h2>Approve {name}?</h2>
      <pre>{JSON.stringify(args, null, 2)}</pre>
      <button onClick={() => decide(id, false)}>Refuse</button>
      <button onClick={() => decide(id, true)}>Approve</button>
    </section>)}
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
