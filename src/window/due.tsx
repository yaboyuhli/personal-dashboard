import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { modules } from '../generated/window.ts';
import { dueFormat } from '../shared/dates.ts';
import type { DueItem, DueResults } from '../shared/notifications.ts';
import en from './en.ts';
import { openDialogFromTrigger } from './useGlide.ts';

const text = en.due;
const openDialog = 'dialog[open], [role="alertdialog"]';
const key = ({ moduleId, id }: DueItem) => moduleId + ':' + id;
const momentKey = (item: DueItem) => JSON.stringify([item.moduleId, item.id, item.due_at]);

export function useDue(token: string) {
  const [openedAt] = useState(Date.now);
  const [results, setResults] = useState<DueResults>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let timer: number;
    let latest = 0;
    async function refresh() {
      const request = ++latest;
      window.clearTimeout(timer);
      const result = await window.dashboard.due(token);
      if (request !== latest) return;
      setFailed(!result.ok);
      if (result.ok) setResults(result.value);
      const next = result.ok && result.value.next ? Date.parse(result.value.next) : Infinity;
      timer = window.setTimeout(refresh, Math.min(60_000, Math.max(25, next - Date.now())));
    }
    const unsubscribe = window.dashboard.onDataChanged(() => void refresh());
    function shown() {
      if (document.visibilityState === 'visible') void refresh();
    }
    document.addEventListener('visibilitychange', shown);
    window.addEventListener('focus', shown);
    void refresh();
    return () => {
      latest++;
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', shown);
      window.removeEventListener('focus', shown);
    };
  }, [token]);

  return { results, failed, openedAt };
}

type ListProps = {
  token: string;
  results?: DueResults;
  failed: boolean;
  choose: (item: DueItem) => void;
};

export function DueList({ token, results, failed, choose }: ListProps) {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState(false);

  async function complete(item: DueItem) {
    setBusy(key(item));
    setError(false);
    const result = await window.dashboard.call(token, item.operation, item.input);
    setError(!result.ok);
    setBusy(undefined);
  }

  return <>
    {failed && <p role="status">{text.failed}</p>}
    {results?.incomplete && <p role="status">{text.incomplete}</p>}
    {!!results && results.items.length < results.count && <p>{text.showing(results.items.length, results.count)}</p>}
    {!results && !failed && <p role="status">{text.loading}</p>}
    {results?.count === 0 && !results.incomplete && <p>{text.empty}</p>}
    {error && <p role="alert">{text.completeFailed}</p>}
    {!!results?.items.length && <ul className="plain-list due-list">
      {results.items.map(item => {
        const name = modules.find(({ manifest }) => manifest.id === item.moduleId)?.manifest.translations.en.navigation;
        return <li key={key(item)}>
          <div>
            <button className="due-title" onClick={() => choose(item)}><strong dir="auto">{item.title}</strong></button>
            <div className="due-meta">{name}{' · '}<time dateTime={item.due_at}>{dueFormat.format(new Date(item.due_at))}</time></div>
          </div>
          <button disabled={busy !== undefined} aria-label={text.completeItem(item.title)}
            onClick={() => void complete(item)}>{text.complete}</button>
        </li>;
      })}
    </ul>}
  </>;
}

export function DueDialog({ close, choose, ...props }: ListProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    openDialogFromTrigger(element);
    closeButton.current?.focus();
    return () => element?.close();
  }, []);

  function finish(item?: DueItem) {
    dialog.current?.close();
    close();
    if (item) choose(item);
  }

  return <dialog ref={dialog} className="due-dialog" aria-labelledby="due-heading" onCancel={event => {
    event.preventDefault();
    finish();
  }}>
    <h2 id="due-heading">{text.title}</h2>
    <button ref={closeButton} onClick={() => finish()}>{text.close}</button>
    <DueList {...props} choose={finish} />
  </dialog>;
}

export function DueMessage({ results, openedAt, paused, choose }: {
  results?: DueResults;
  openedAt: number;
  paused: boolean;
  choose: (item: DueItem) => void;
}) {
  const [blocked, setBlocked] = useState(false);
  const announced = useRef(new Set<string>());
  const [current, setCurrent] = useState<string>();
  const visible = results?.items.find(item => momentKey(item) === current);
  useLayoutEffect(() => {
    function update() {
      setBlocked(!!document.querySelector(openDialog));
    }
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    update();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (visible) return;
    if (paused || blocked || document.querySelector(openDialog)) {
      setCurrent(undefined);
      return;
    }
    const next = results?.items.find(item => Date.parse(item.due_at) > openedAt && !announced.current.has(momentKey(item)));
    if (next) {
      const moment = momentKey(next);
      announced.current.add(moment);
      setCurrent(moment);
    } else {
      setCurrent(undefined);
    }
  }, [paused, blocked, visible, results, openedAt]);

  return <div className="due-message" data-visible={!!visible}>
    <span role="status">{visible && text.message(visible.title)}</span>
    {visible && <>
      <button onClick={() => { setCurrent(undefined); choose(visible); }}>{text.openItem}</button>
      <button onClick={() => setCurrent(undefined)}>{text.dismiss}</button>
    </>}
  </div>;
}
