import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { homeLayoutLimit, mergeHomeLayout, widgetSizes, type HomeLayout } from '../shared/home-layout.ts';
import homeText from './home-text.ts';
import { useUnsaved } from './unsaved.ts';
import './home.css';

import type { WidgetSize } from './widget.ts';
export type { WidgetSize } from './widget.ts';

export interface HomeWidget {
  id: string;
  title: string;
  size: WidgetSize;
  content: ReactNode;
}

export interface HomeProps {
  token: string;
  name: string;
  now: Date;
  widgets: readonly HomeWidget[];
  due?: ReactNode;
}

export interface WisdomCardProps {
  text: string;
  source: string;
}

function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return homeText.greetings.morning;
  if (hour >= 12 && hour < 18) return homeText.greetings.afternoon;
  return homeText.greetings.evening;
}

function formatDate(now: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
}

function WidgetCard({ widget, controls, drag }: {
  widget: HomeWidget;
  controls?: ReactNode;
  drag?: React.HTMLAttributes<HTMLElement>;
}) {
  const headingId = useId();

  return (
    <section
      className="home-widget"
      data-size={widget.size}
      aria-labelledby={headingId}
      {...drag}
    >
      <h2 id={headingId} className="home-widget-title">
        {widget.title}
      </h2>
      <div className="home-widget-body" inert={controls ? true : undefined}>{widget.content}</div>
      {controls}
    </section>
  );
}

export function Home({ token, name, now, widgets, due }: HomeProps) {
  const greeting = greetingForHour(now.getHours());
  const formattedDate = formatDate(now);
  const [saved, setSaved] = useState<HomeLayout>();
  const [draft, setDraft] = useState<HomeLayout>();
  const [undo, setUndo] = useState<HomeLayout>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [announcement, announce] = useState('');
  const dragged = useRef<string>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const controls = useRef(new Map<string, HTMLButtonElement>());
  const focus = useRef<string | null>(null);
  const byId = new Map(widgets.map(widget => [widget.id, widget]));
  const layout = draft ?? (saved && mergeHomeLayout(saved, widgets)) ?? [];
  const visible = layout.filter(({ id, hidden }) => byId.has(id) && !hidden);
  const hidden = layout.filter(entry => byId.has(entry.id) && entry.hidden);
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(mergeHomeLayout(saved ?? [], widgets));
  useUnsaved(dirty);

  useEffect(() => {
    let live = true;
    void window.dashboard.readHomeLayout(token).then(result => {
      if (!live) return;
      if (result.ok) setSaved(result.value);
      else setError(homeText.loadError);
    });
    return () => { live = false; };
  }, [token]);

  useLayoutEffect(() => {
    if (focus.current === null) return;
    const button = controls.current.get(focus.current) ?? toolbar.current?.querySelector('button:not(:disabled)');
    button?.focus();
    focus.current = null;
  });

  function move(id: string, target: string, direction?: 'earlier' | 'later') {
    if (!draft || saving || id === target) return;
    const from = draft.findIndex(entry => entry.id === id);
    const to = draft.findIndex(entry => entry.id === target);
    const next = [...draft];
    const [entry] = next.splice(from, 1);
    next.splice(to, 0, entry);
    focus.current = id + (direction ?? 'hide');
    announce(homeText.position(byId.get(id)!.title, visible.findIndex(item => item.id === target) + 1, visible.length));
    setDraft(next);
  }

  function setHidden(id: string, hide: boolean) {
    const next = layout.map(entry => entry.id === id ? { ...entry, hidden: hide } : entry);
    const title = byId.get(id)!.title;
    focus.current = id + (hide ? 'add' : 'hide');
    announce(hide ? homeText.hiddenStatus(title) : homeText.position(title,
      next.filter(entry => byId.has(entry.id) && !entry.hidden).findIndex(entry => entry.id === id) + 1,
      visible.length + 1));
    setDraft(next);
  }

  async function save(next: HomeLayout, undoing = false) {
    if (!saved || saving) return;
    // Newly offered defaults at the end can still be supplied by the registry.
    const stored = [...next];
    const previouslySaved = new Set(saved.map(({ id }) => id));
    const defaultOrder = new Map(widgets.map(({ id }, index) => [id, index]));
    let end = widgets.length;
    while (stored.length > homeLayoutLimit) {
      const { id, size, hidden } = stored[stored.length - 1];
      const index = defaultOrder.get(id);
      if (previouslySaved.has(id) || hidden || index === undefined || index >= end || size !== byId.get(id)?.size) break;
      end = index;
      stored.pop();
    }
    if (stored.length > homeLayoutLimit) {
      setError(homeText.limitError);
      return;
    }
    setSaving(true);
    setError('');
    const result = await window.dashboard.saveHomeLayout(token, stored);
    setSaving(false);
    if (!result.ok) {
      setError(homeText.saveError);
      return;
    }
    setUndo(undoing ? undefined : saved);
    setSaved(stored);
    setDraft(undefined);
    focus.current = '';
  }

  function buttonRef(id: string, action: string) {
    return (button: HTMLButtonElement | null) => {
      const key = id + action;
      if (button) controls.current.set(key, button);
      else controls.current.delete(key);
    };
  }

  return (
    <div className="home">
      <header className="home-header">
        <h1 className="home-greeting">
          {greeting}, <bdi>{name}</bdi>
        </h1>
        <p className="home-date">
          <time dateTime={now.toISOString()}>{formattedDate}</time>
        </p>
        <div className="home-widget-controls" ref={toolbar}>
          {draft ? <>
            <button className="button-primary" disabled={saving || !dirty} onClick={() => void save(draft)}>{homeText.save}</button>
            <button disabled={saving} onClick={() => {
              focus.current = '';
              setError('');
              setDraft(undefined);
            }}>{homeText.cancel}</button>
            <button disabled={saving} onClick={() => setDraft(mergeHomeLayout(
              draft.filter(({ id }) => !byId.has(id)), widgets,
            ))}>{homeText.reset}</button>
          </> : <>
            <button disabled={!saved || saving} onClick={() => {
              focus.current = '';
              announce('');
              setDraft(layout);
            }}>{homeText.customize}</button>
            {undo && <button disabled={saving} onClick={() => void save(undo, true)}>{homeText.undo}</button>}
          </>}
        </div>
      </header>
      {!!error && <p role="alert">{error}</p>}
      <div role="status" className="home-announcement">{draft && announcement}</div>
      {due}
      {saved && (visible.length === 0 ? (
        <section className="home-empty" aria-label={homeText.widgetsLabel}>
          <h2 className="home-empty-title">{homeText.emptyTitle}</h2>
          <p className="home-empty-body">{homeText.emptyBody}</p>
        </section>
      ) : (
        <div className="home-grid" role="group" aria-label={homeText.widgetsLabel}>
          {visible.map(({ id, size }, index) => (
            <WidgetCard key={id} widget={{ ...byId.get(id)!, size }} drag={draft && !saving ? {
              draggable: true,
              title: homeText.drag,
              onDragStart(event) {
                dragged.current = id;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', id);
              },
              onDragEnd() { dragged.current = null; },
              onDragOver(event) {
                if (dragged.current && dragged.current !== id) event.preventDefault();
              },
              onDrop(event) {
                event.preventDefault();
                if (dragged.current) move(dragged.current, id);
                dragged.current = null;
              },
            } : undefined} controls={draft && (
              <div className="home-widget-controls" role="group" aria-label={byId.get(id)!.title}>
                <button ref={buttonRef(id, 'earlier')} disabled={saving} aria-disabled={index === 0}
                  onClick={() => { if (index > 0) move(id, visible[index - 1].id, 'earlier'); }}>{homeText.earlier}</button>
                <button ref={buttonRef(id, 'later')} disabled={saving} aria-disabled={index === visible.length - 1}
                  onClick={() => { if (index < visible.length - 1) move(id, visible[index + 1].id, 'later'); }}>{homeText.later}</button>
                <label>{homeText.size}{' '}
                  <select value={size} disabled={saving} onChange={event => {
                    const size = widgetSizes.find(size => size === event.target.value);
                    if (size) setDraft(draft.map(entry => entry.id === id ? { ...entry, size } : entry));
                  }}>
                    {widgetSizes.map(size => <option key={size} value={size}>{homeText.sizes[size]}</option>)}
                  </select>
                </label>
                <button ref={buttonRef(id, 'hide')} disabled={saving} onClick={() => setHidden(id, true)}>{homeText.hide}</button>
              </div>
            )} />
          ))}
        </div>
      ))}
      {draft && hidden.length > 0 && <section aria-labelledby="home-hidden-widgets">
        <h2 id="home-hidden-widgets">{homeText.hidden}</h2>
        <ul className="plain-list">
          {hidden.map(({ id }) => <li key={id} className="home-widget-controls">
            <span>{byId.get(id)!.title}</span>
            <button ref={buttonRef(id, 'add')} disabled={saving} onClick={() => setHidden(id, false)}>{homeText.add}</button>
          </li>)}
        </ul>
      </section>}
    </div>
  );
}

export function WisdomCard({ text, source }: WisdomCardProps) {
  return (
    <figure className="wisdom-card" aria-label={homeText.wisdomLabel}>
      <blockquote className="wisdom-card-quote">{text}</blockquote>
      <figcaption className="wisdom-card-source">{source}</figcaption>
    </figure>
  );
}

