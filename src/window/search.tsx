import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { modules } from '../generated/window.ts';
import type { CallResult } from '../shared/bridge.ts';
import { searchQueryLimit, type SearchHit, type SearchResults } from '../shared/search.ts';
import en from './en.ts';
import { Icon } from './icons.tsx';

export function Search({ token, navRef, inputRef, onQueryChange, close, choose }: {
  token: string;
  navRef: RefObject<HTMLElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (hasQuery: boolean) => void;
  close: (restoreFocus: boolean) => void;
  choose: (hit: SearchHit) => void;
}) {
  const [text, setText] = useState('');
  const query = text.trim();
  const hasQuery = query.length > 0;
  const valid = hasQuery && query.length <= searchQueryLimit;
  const [state, setState] = useState<{ query: string; result: CallResult<SearchResults> } | null>(null);
  const fresh = state?.query === query;
  const results = valid && state?.result.ok ? state.result.value : null;

  useLayoutEffect(() => {
    inputRef.current?.focus();
  }, [inputRef]);

  useEffect(() => {
    onQueryChange(hasQuery);
  }, [hasQuery, onQueryChange]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const path = event.composedPath();
      if (navRef.current && path.includes(navRef.current)) return;
      if (path.some(node => node instanceof HTMLDialogElement)) return;
      close(false);
    }
    function onFocusIn(event: FocusEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (navRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('dialog')) return;
      close(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [navRef, close]);

  useEffect(() => {
    if (!valid) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      const result = await window.dashboard.search(token, query);
      if (live) setState({ query, result });
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [token, query, valid]);

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (text.length > 0) {
        setText('');
        setState(null);
        inputRef.current?.focus();
      } else {
        close(true);
      }
      return;
    }
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-search-hit]'));
    if (event.key === 'Enter' && event.target === inputRef.current) {
      event.preventDefault();
      if (fresh && buttons.length) buttons[0].click();
      return;
    }
    if (!fresh || !buttons.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'ArrowDown' ? current + 1 : current < 0 ? buttons.length - 1 : current - 1;
      (buttons[next] ?? inputRef.current)?.focus();
    }
  }

  const status = !hasQuery ? '' : !valid ? en.search.long :
    !fresh ? en.search.loading : !results ? en.search.failed :
    results.hits.length ? en.search.found(results.hits.length) : results.incomplete ? '' : en.search.empty;
  const statusText = `${status}${fresh && results?.incomplete ? ` ${en.search.incomplete}` : ''}`.trim();

  return (
    <search className="nav-search" onKeyDown={keys}>
      <div className="search-field">
        <Icon name="search" />
        <input ref={inputRef} type="search" dir="auto" aria-label={en.search.query}
          placeholder={en.search.title} value={text}
          onChange={event => {
            const next = event.target.value;
            setText(next);
            if (!next.trim()) setState(null);
          }} />
        <button type="button" className="search-close" aria-label={en.search.close}
          onClick={() => close(true)}>
          <Icon name="close" />
        </button>
      </div>
      <div className="search-results" hidden={!hasQuery}>
        <p role="status" className="search-status" data-empty={!statusText || undefined}>{statusText}</p>
        {hasQuery && modules.map(({ manifest }) => {
          const hits = results?.hits.filter(hit => hit.moduleId === manifest.id);
          if (!hits?.length) return null;
          return (
            <section key={manifest.id} aria-labelledby={`search-group-${manifest.id}`}>
              <h3 id={`search-group-${manifest.id}`}>{manifest.translations.en.navigation}</h3>
              <ul className="plain-list alive-list">
                {hits.map((hit, index) => (
                  <li key={index}>
                    <button type="button" data-search-hit aria-disabled={!fresh || undefined}
                      onClick={() => { if (fresh) choose(hit); }}>
                      <strong dir="auto">{hit.title}</strong>
                      {hit.excerpt && <span dir="auto">{hit.excerpt}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </search>
  );
}
