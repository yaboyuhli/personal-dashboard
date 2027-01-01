import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { modules } from '../generated/window.ts';
import type { CallResult } from '../shared/bridge.ts';
import { searchQueryLimit, type SearchHit, type SearchResults } from '../shared/search.ts';
import en from './en.ts';
import { openDialogFromTrigger } from './useGlide.ts';

export function Search({ token, close, choose }: {
  token: string;
  close: () => void;
  choose: (hit: SearchHit) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const query = text.trim();
  const valid = query.length > 0 && query.length <= searchQueryLimit;
  const [response, setResponse] = useState<CallResult<SearchResults> | null>(null);
  const results = response?.ok ? response.value : null;

  useLayoutEffect(() => {
    const element = dialog.current;
    openDialogFromTrigger(element);
    input.current?.focus();
    return () => element?.close();
  }, []);

  useLayoutEffect(() => {
    if (!valid) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      const result = await window.dashboard.search(token, query);
      if (live) setResponse(result);
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [token, query, valid]);

  function keys(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      finish(close);
      return;
    }
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-search-hit]'));
    if (!buttons.length) return;
    if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault();
      buttons[0].click();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'ArrowDown' ? current + 1 : current < 0 ? buttons.length - 1 : current - 1;
      (buttons[next] ?? input.current)?.focus();
    }
  }

  function finish(action: () => void) {
    dialog.current?.close();
    action();
  }

  const status = !query ? en.search.start : !valid ? en.search.long :
    !response ? en.search.loading : !results ? en.search.failed :
    results.hits.length ? en.search.found(results.hits.length) : results.incomplete ? '' : en.search.empty;

  return (
    <dialog ref={dialog} className="search-dialog" aria-labelledby="search-heading" onKeyDown={keys}
      onCancel={event => {
        event.preventDefault();
        finish(close);
      }}>
      <h2 id="search-heading">{en.search.title}</h2>
      <input ref={input} type="search" dir="auto" aria-label={en.search.query} value={text}
        onChange={event => {
          if (event.target.value.trim() !== query) setResponse(null);
          setText(event.target.value);
        }} />
      <p role="status">{status}{results?.incomplete && ` ${en.search.incomplete}`}</p>
      {modules.map(({ manifest }) => {
        const hits = results?.hits.filter(hit => hit.moduleId === manifest.id);
        if (!hits?.length) return null;
        return (
          <section key={manifest.id} aria-labelledby={`search-group-${manifest.id}`}>
            <h3 id={`search-group-${manifest.id}`}>{manifest.translations.en.navigation}</h3>
            <ul className="plain-list">
              {hits.map((hit, index) => (
                <li key={index}>
                  <button type="button" data-search-hit onClick={() => finish(() => choose(hit))}>
                    <strong dir="auto">{hit.title}</strong>
                    {hit.excerpt && <span dir="auto">{hit.excerpt}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <button type="button" onClick={() => finish(close)}>{en.search.close}</button>
    </dialog>
  );
}
