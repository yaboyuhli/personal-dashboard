import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { modules } from '../generated/window.ts';
import en from './en.ts';
import './shell.css';

document.title = en.title;

function Shell() {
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
      <main>{Page && <Page />}</main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Shell />);
