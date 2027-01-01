import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  changeHomeWidget, compareHomePosition, defaultHomeLayout, homeColumns, homeLayoutLimit,
  homeRowRem, mergeHomeLayout, setHomeWidgetHidden, type HomeLayout, type HomeLayoutEntry,
} from '../shared/home-layout.ts';
import homeText from './home-text.ts';
import { motionOff, useGlide } from './useGlide.ts';
import { useUnsaved } from './unsaved.ts';
import './home.css';

import type { WidgetFootprint } from './widget.ts';
export type { WidgetFootprint, WidgetSize } from './widget.ts';

export interface HomeWidget {
  id: string;
  title: string;
  size: WidgetFootprint;
  content: ReactNode;
}

export interface HomeProps {
  token: string;
  name: string;
  now: Date;
  widgets: readonly HomeWidget[];
  widgetsReady?: boolean;
  widgetsFailed?: boolean;
  onRetryWidgets?: () => void;
  readyLiveModules?: readonly string[];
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

type Handle = 'move' | 'resize';

function rowOffset(rows: number) {
  return rows * homeRowRem;
}

function gridHeight(rows: number) {
  return `calc(${rowOffset(rows)}rem - var(--space-5))`;
}

function widgetPosition({ x, y, w, h }: HomeLayoutEntry): CSSProperties {
  return {
    insetInlineStart: `calc(${100 * x / homeColumns}% + ${x / homeColumns} * var(--space-5))`,
    insetBlockStart: `${rowOffset(y)}rem`,
    inlineSize: `calc(${100 * w / homeColumns}% - ${1 - w / homeColumns} * var(--space-5))`,
    blockSize: gridHeight(h),
  };
}

function WidgetCard({ widget, actions, resize, onMove, position, wide, stagger }: {
  widget: HomeWidget;
  actions?: ReactNode;
  resize?: ReactNode;
  onMove?: (event: PointerEvent<HTMLElement>) => void;
  position: HomeLayoutEntry;
  wide: boolean;
  stagger?: number;
}) {
  const headingId = useId();
  const style: CSSProperties | undefined = wide || stagger !== undefined
    ? { ...(wide ? widgetPosition(position) : {}), ...(stagger !== undefined ? { '--stagger': stagger } as CSSProperties : {}) }
    : undefined;
  return (
    <section className="home-widget" data-glide-id={widget.id} style={style} data-enter={stagger !== undefined || undefined}
      data-short={wide && position.h === 1} data-narrow={wide && position.w === 1} aria-labelledby={headingId}>
      <header className="home-widget-header" onPointerDown={onMove} data-movable={!!onMove}>
        <h2 id={headingId} className="home-widget-title">{widget.title}</h2>
        {actions}
      </header>
      <div className="home-widget-scroll" tabIndex={0} role="group" aria-labelledby={headingId}>
        <div className="home-widget-body">{widget.content}</div>
      </div>
      {resize && <div className="home-widget-footer">{resize}</div>}
    </section>
  );
}

export function Home({
  token, name, now, widgets, widgetsReady = true, widgetsFailed = false, onRetryWidgets, readyLiveModules = [], due,
}: HomeProps) {
  const greeting = greetingForHour(now.getHours());
  const formattedDate = formatDate(now);
  const [saved, setSaved] = useState<HomeLayout>();
  const [draft, setDraft] = useState<HomeLayout>();
  const [undo, setUndo] = useState<HomeLayout>();
  const [entering, setEntering] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [announcement, announce] = useState('');
  const home = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<(() => void) | null>(null);
  const [wide, setWide] = useState(false);
  const [preview, setPreview] = useState<{ id: string; entry: HomeLayoutEntry; layout: HomeLayout; rows: number }>();
  const toolbar = useRef<HTMLDivElement>(null);
  const controls = useRef(new Map<string, HTMLButtonElement>());
  const focus = useRef<string | null>(null);
  const byId = new Map(widgets.map(widget => [widget.id, widget]));
  const ids = new Set(byId.keys());
  const baseline = mergeHomeLayout(saved ?? defaultHomeLayout, widgets);
  const layout = draft ?? baseline;
  const visible = layout.widgets.filter(({ id, hidden }) => ids.has(id) && !hidden).sort(compareHomePosition);
  const hidden = layout.widgets.filter(entry => ids.has(entry.id) && entry.hidden);
  const previewById = preview ? new Map(preview.layout.widgets.map(entry => [entry.id, entry])) : null;
  const positionFor = (entry: HomeLayoutEntry) =>
    previewById && entry.id !== preview?.id ? (previewById.get(entry.id) ?? entry) : entry;
  const rows = Math.max(0, ...visible.map(({ y, h }) => y + h), preview?.rows ?? 0);
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(baseline);
  useUnsaved(dirty);
  useGlide(
    grid,
    [wide, visible.map(entry => {
      const pos = positionFor(entry);
      return `${entry.id}:${pos.x},${pos.y},${pos.w},${pos.h}`;
    }).join('|')],
    { skipId: preview?.id, enabled: !entering },
  );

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

  useLayoutEffect(() => {
    const container = home.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const fits = entry.contentRect.width >= 56 * rem;
      if (!fits) drag.current?.();
      setWide(fits);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      drag.current?.();
    };
  }, []);

  useEffect(() => {
    const container = home.current;
    if (!container) return;
    let raf = 0;
    let pendingEvent: globalThis.PointerEvent | null = null;
    let activeCard: HTMLElement | null = null;

    function isActiveFrame() {
      const frame = document.documentElement.dataset.frame;
      return !motionOff() && (frame === 'tech' || frame === 'holo');
    }

    function clearCard() {
      if (!activeCard) return;
      delete activeCard.dataset.pointer;
      activeCard.style.removeProperty('--card-px');
      activeCard.style.removeProperty('--card-py');
      activeCard.style.removeProperty('--card-angle');
      activeCard = null;
    }

    function flush() {
      raf = 0;
      const event = pendingEvent;
      pendingEvent = null;
      if (!event || !isActiveFrame()) {
        clearCard();
        return;
      }
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.home-widget') : null;
      if (!target || !container!.contains(target)) {
        clearCard();
        return;
      }
      if (activeCard && activeCard !== target) clearCard();
      activeCard = target;
      const rect = target.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const angle = Math.atan2(y - rect.height / 2, x - rect.width / 2) * (180 / Math.PI) + 90;
      target.dataset.pointer = 'true';
      target.style.setProperty('--card-px', `${Math.round(x)}px`);
      target.style.setProperty('--card-py', `${Math.round(y)}px`);
      target.style.setProperty('--card-angle', `${Math.round(angle)}deg`);
    }

    function onMove(event: globalThis.PointerEvent) {
      if (!isActiveFrame()) {
        clearCard();
        return;
      }
      pendingEvent = event;
      if (!raf) raf = window.requestAnimationFrame(flush);
    }

    function onLeave() {
      pendingEvent = null;
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      clearCard();
    }

    const observer = new MutationObserver(() => {
      if (!isActiveFrame()) onLeave();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion', 'data-frame'] });

    container.addEventListener('pointermove', onMove, { passive: true });
    container.addEventListener('pointerleave', onLeave, { passive: true });
    window.addEventListener('blur', onLeave);
    return () => {
      observer.disconnect();
      onLeave();
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
    };
  }, []);

  function apply(next: HomeLayout, id: string) {
    const entry = next.widgets.find(widget => widget.id === id)!;
    announce(homeText.position(byId.get(id)!.title, entry));
    setDraft(next);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>, id: string, mode: Handle) {
    if (!draft || !wide || saving || drag.current) return;
    const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
    const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
    if (!dx && !dy) return;
    event.preventDefault();
    focus.current = id + mode;
    const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    apply(changeHomeWidget(draft, ids, id, mode, direction * dx, dy), id);
  }

  function startDrag(event: PointerEvent<HTMLElement>, id: string, mode: Handle) {
    if (!draft || !wide || saving || drag.current || !grid.current || event.button !== 0 || !event.isPrimary) return;
    const surface = grid.current;
    const start = draft;
    const handle = event.currentTarget;
    const pointer = event.pointerId;
    const scroller = surface.closest('main');
    const initial = surface.getBoundingClientRect();
    const direction = getComputedStyle(surface).direction === 'rtl' ? -1 : 1;
    const gap = parseFloat(getComputedStyle(surface).columnGap);
    const row = rowOffset(1) * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const origin = { x: event.clientX - initial.left, y: event.clientY - initial.top };
    let point = { x: event.clientX, y: event.clientY };
    const listeners = new AbortController();
    let frame = 0;
    let dx: number | undefined;
    let dy: number | undefined;
    let next = start;

    function update() {
      const rect = surface.getBoundingClientRect();
      const columns = direction * Math.round((point.x - rect.left - origin.x) / ((rect.width + gap) / homeColumns));
      const rows = Math.round((point.y - rect.top - origin.y) / row);
      if (columns === dx && rows === dy) return;
      dx = columns;
      dy = rows;
      next = changeHomeWidget(start, ids, id, mode, dx, dy);
      setPreview({
        id,
        entry: next.widgets.find(widget => widget.id === id)!,
        layout: next,
        rows: Math.max(...next.widgets.filter(widget => ids.has(widget.id) && !widget.hidden)
          .map(({ y, h }) => y + h)),
      });
    }

    function tick() {
      if (scroller) {
        const { top, bottom } = scroller.getBoundingClientRect();
        const edge = 48;
        const delta = Math.max(0, point.y - bottom + edge) - Math.max(0, top + edge - point.y);
        if (delta) scroller.scrollTop += Math.sign(delta) * Math.min(20, Math.abs(delta) / 3);
      }
      update();
      frame = requestAnimationFrame(tick);
    }

    function track(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointer) return;
      point = { x: event.clientX, y: event.clientY };
      update();
    }

    function finish(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointer) return;
      track(event);
      stop();
      if (dx || dy) {
        focus.current = id + mode;
        apply(next, id);
      }
    }

    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    }

    function cancel(event: globalThis.PointerEvent) {
      if (event.pointerId === pointer) stop();
    }

    function stop() {
      cancelAnimationFrame(frame);
      listeners.abort();
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      drag.current = null;
      setPreview(undefined);
    }

    drag.current = stop;
    handle.setPointerCapture(pointer);
    const options = { signal: listeners.signal };
    handle.addEventListener('pointermove', track, options);
    handle.addEventListener('pointerup', finish, options);
    handle.addEventListener('pointercancel', cancel, options);
    handle.addEventListener('lostpointercapture', cancel, options);
    window.addEventListener('keydown', escape, { ...options, capture: true });
    tick();
  }

  function setHidden(id: string, hide: boolean) {
    drag.current?.();
    const next = setHomeWidgetHidden(layout, ids, id, hide);
    focus.current = id + (hide ? 'add' : 'hide');
    if (hide) {
      announce(homeText.hiddenStatus(byId.get(id)!.title));
      setDraft(next);
    } else {
      apply(next, id);
    }
  }

  async function save(next: HomeLayout, undoing = false) {
    if (!saved || !widgetsReady || saving || drag.current) return;
    const readyModules = new Set(readyLiveModules);
    const cleaned: HomeLayout = {
      version: 2,
      widgets: next.widgets.filter(entry => {
        if (ids.has(entry.id)) return true;
        const moduleId = entry.id.split('.')[0];
        return !readyModules.has(moduleId);
      }),
    };
    if (cleaned.widgets.length > homeLayoutLimit) {
      setError(homeText.limitError);
      return;
    }
    setSaving(true);
    setError('');
    const result = await window.dashboard.saveHomeLayout(token, cleaned);
    setSaving(false);
    if (!result.ok) {
      setError(homeText.saveError);
      return;
    }
    setUndo(undoing ? undefined : saved);
    setSaved(cleaned);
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
    <div className="home" ref={home}>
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
              drag.current?.();
              focus.current = '';
              setError('');
              setDraft(undefined);
            }}>{homeText.cancel}</button>
            <button disabled={saving} onClick={() => {
              drag.current?.();
              setDraft(mergeHomeLayout({ version: 2, widgets: draft.widgets.filter(({ id }) => !ids.has(id)) }, widgets));
            }}>{homeText.reset}</button>
          </> : <>
            <button disabled={!saved || !widgetsReady || saving} onClick={() => {
              focus.current = '';
              announce('');
              setEntering(false);
              setDraft(layout);
            }}>{homeText.customize}</button>
            {undo && <button disabled={saving} onClick={() => void save(undo, true)}>{homeText.undo}</button>}
          </>}
        </div>
      </header>
      {!!error && <p role="alert">{error}</p>}
      {widgetsFailed && (
        <p role="alert" className="home-widget-controls">
          <span>{homeText.widgetsLoadError}</span>
          {onRetryWidgets && <button type="button" onClick={onRetryWidgets}>{homeText.retry}</button>}
        </p>
      )}
      <div role="status" className="home-announcement">{draft && announcement}</div>
      {draft && !wide && <p className="home-grid-note">{homeText.narrow}</p>}
      {due}
      {saved && (visible.length === 0 ? (
        <section className="home-empty" aria-label={homeText.widgetsLabel}>
          <h2 className="home-empty-title">{homeText.emptyTitle}</h2>
          <p className="home-empty-body">{homeText.emptyBody}</p>
        </section>
      ) : (
        <div ref={grid} className="home-grid" data-wide={wide} role="group" aria-label={homeText.widgetsLabel}
          style={wide ? { minBlockSize: gridHeight(rows + (preview ? 8 : 0)) } : undefined}>
          {visible.map((entry, index) => {
            const { id } = entry;
            const widget = byId.get(id)!;
            function handle(mode: Handle, icon: string) {
              return <button ref={buttonRef(id, mode)} className={`home-handle home-handle-${mode}`} disabled={saving}
                aria-label={homeText[mode](widget.title)} title={homeText[mode](widget.title)} aria-describedby="home-grid-keys"
                onKeyDown={event => handleKey(event, id, mode)}
                onPointerDown={mode === 'resize' ? event => startDrag(event, id, mode) : undefined}>{icon}</button>;
            }
            return <WidgetCard key={id} widget={widget} position={positionFor(entry)} wide={wide}
              stagger={entering ? Math.min(index, 5) : undefined}
              onMove={draft && wide && !saving ? event => startDrag(event, id, 'move') : undefined}
              resize={draft && wide && handle('resize', '⤡')}
              actions={draft && <>
                {wide && handle('move', '✥')}
                <button ref={buttonRef(id, 'hide')} disabled={saving} aria-label={homeText.hideWidget(widget.title)}
                  title={homeText.hideWidget(widget.title)} onPointerDown={event => event.stopPropagation()}
                  onClick={() => setHidden(id, true)}>{wide ? '×' : homeText.hide}</button>
              </>} />;
          })}
          {wide && preview && <div className="home-drop-outline" aria-hidden="true" style={widgetPosition(preview.entry)} />}
        </div>
      ))}
      {draft && wide && <span id="home-grid-keys" hidden>{homeText.keys}</span>}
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

