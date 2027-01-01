import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  changeHomeWidget, compareHomePosition, defaultHomeLayout, homeColumnScale, homeFineColumns,
  homeGreetingId, homeLayoutLimit, homeRowScale, mergeHomeLayout, moveHomeWidget,
  reorderHomeWidget, resizeHomeWidget, setHomeWidgetHidden, setHomeWidgetStyle, snapHomeRect,
  type HomeLayout, type HomeLayoutEntry, type ResizeEdges, type SnapGuide,
} from '../shared/home-layout.ts';
import homeText from './home-text.ts';
import { gridHeight, guidePosition, rowOffset, WidgetCard, widgetPosition, type HomeWidget, type ResizeEdge } from './home-widget.tsx';
import { Icon } from './icons.tsx';
import { motionOff, useGlide } from './useGlide.ts';
import { useUnsaved } from './unsaved.ts';
import './home.css';

export type { HomeWidget } from './home-widget.tsx';
export type { WidgetFootprint, WidgetSize } from './widget.ts';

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

const maxUndoHistory = 50;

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

export function Home({
  token, name, now, widgets, widgetsReady = true, widgetsFailed = false, onRetryWidgets, readyLiveModules = [], due,
}: HomeProps) {
  const greeting = greetingForHour(now.getHours());
  const formattedDate = formatDate(now);
  const [saved, setSaved] = useState<HomeLayout>();
  const [draft, setDraft] = useState<HomeLayout>();
  const [history, setHistory] = useState<HomeLayout[]>([]);
  const [undo, setUndo] = useState<HomeLayout>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [entering, setEntering] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [announcement, announce] = useState('');
  const home = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<(() => void) | null>(null);
  const [wide, setWide] = useState(false);
  const [preview, setPreview] = useState<{
    id: string;
    entry: HomeLayoutEntry;
    layout: HomeLayout;
    rows: number;
    guides: SnapGuide[];
  }>();
  const toolbar = useRef<HTMLDivElement>(null);
  const controls = useRef(new Map<string, HTMLButtonElement>());
  const focus = useRef<string | null>(null);

  const greetingWidget: HomeWidget = {
    id: homeGreetingId,
    title: homeText.greetingWidgetTitle,
    size: { w: 12, h: 4 },
    titleDefault: false,
    content: (
      <div className="home-greeting-content">
        <h1 className="home-greeting">
          {greeting}, <bdi>{name}</bdi>
        </h1>
        <p className="home-date">
          <time dateTime={now.toISOString()}>{formattedDate}</time>
        </p>
      </div>
    ),
  };

  const allWidgets: readonly HomeWidget[] = [greetingWidget, ...widgets];
  const byId = new Map(allWidgets.map(widget => [widget.id, widget]));
  const ids = new Set(byId.keys());
  const offered = allWidgets.map(({ id, size, card, titleDefault }) => ({
    id,
    size,
    ...(card === false ? { card: false as const } : {}),
    ...(titleDefault === false ? { title: false as const } : {}),
  }));
  const baseline = mergeHomeLayout(saved ?? defaultHomeLayout, offered);
  const layout = draft ?? baseline;
  const visibleEntries = layout.widgets.filter(({ id, hidden }) => ids.has(id) && !hidden);
  const layerById = new Map(layout.widgets.map((entry, index) => [entry.id, index + 1]));
  const visible = [...visibleEntries].sort(compareHomePosition);
  const hidden = layout.widgets.filter(entry => ids.has(entry.id) && entry.hidden);
  const greetingVisible = visibleEntries.some(({ id }) => id === homeGreetingId);
  const previewById = preview ? new Map(preview.layout.widgets.map(entry => [entry.id, entry])) : null;
  const positionFor = (entry: HomeLayoutEntry) =>
    previewById ? (previewById.get(entry.id) ?? entry) : entry;
  const rows = Math.max(0, ...visibleEntries.map(entry => {
    const pos = positionFor(entry);
    return pos.y + pos.h;
  }), preview?.rows ?? 0);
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

  useEffect(() => {
    if (!draft) return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        const target = event.target;
        if (target instanceof HTMLElement && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
          return;
        }
        event.preventDefault();
        undoStep();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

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
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.home-widget:not([data-card="false"])') : null;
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

  function commit(next: HomeLayout, message?: string) {
    if (!draft || JSON.stringify(next) === JSON.stringify(draft)) return;
    setHistory(prev => [...prev.slice(-(maxUndoHistory - 1)), draft]);
    if (message !== undefined) announce(message);
    setDraft(next);
  }

  function undoStep() {
    if (saving || drag.current || history.length === 0) return;
    const previous = history[history.length - 1];
    const restored = draft
      ? previous.widgets.find(entry => !entry.hidden && draft.widgets.some(cur => cur.id === entry.id && cur.hidden))
      : undefined;
    focus.current = restored ? restored.id + (wide ? 'move' : 'hide') : '';
    setHistory(prev => prev.slice(0, -1));
    setDraft(previous);
  }

  function apply(next: HomeLayout, id: string) {
    const entry = next.widgets.find(widget => widget.id === id)!;
    commit(next, homeText.position(byId.get(id)!.title, entry));
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>, id: string, mode: Handle) {
    if (!draft || !wide || saving || drag.current) return;
    const stepX = event.shiftKey ? 1 : homeColumnScale;
    const stepY = event.shiftKey ? 1 : homeRowScale;
    const dx = (Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')) * stepX;
    const dy = (Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')) * stepY;
    if (!dx && !dy) return;
    event.preventDefault();
    focus.current = id + mode;
    const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    apply(changeHomeWidget(draft, ids, id, mode, direction * dx, dy), id);
  }

  function startPointerOp(
    event: PointerEvent<HTMLElement>,
    id: string,
    op: { kind: 'move' } | { kind: 'resize'; edge: ResizeEdge },
  ) {
    if (!draft || !wide || saving || drag.current || !grid.current || event.button !== 0 || !event.isPrimary) return;
    const surface = grid.current;
    const start = draft;
    const handle = event.currentTarget;
    const pointer = event.pointerId;
    const scroller = surface.closest('main');
    const initial = surface.getBoundingClientRect();
    const direction = getComputedStyle(surface).direction === 'rtl' ? -1 : 1;
    const gap = parseFloat(getComputedStyle(surface).columnGap);
    const rowPx = rowOffset(1) * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const startClient = { x: event.clientX, y: event.clientY };
    const origin = { x: event.clientX - initial.left, y: event.clientY - initial.top };
    let point = { x: event.clientX, y: event.clientY };
    let altOff = event.altKey;
    let started = false;
    const listeners = new AbortController();
    let frame = 0;
    let lastKey = '';
    let next = start;
    const others = start.widgets.filter(entry => entry.id !== id && ids.has(entry.id) && !entry.hidden);

    function compute() {
      const rect = surface.getBoundingClientRect();
      const colPx = (rect.width + gap) / homeFineColumns;
      // A scrollbar that appears or a resized window changes the width; the grabbed point scales with it.
      const originX = origin.x * (rect.width + gap) / (initial.width + gap);
      const dx = direction * Math.round((point.x - rect.left - originX) / colPx);
      const dy = Math.round((point.y - rect.top - origin.y) / rowPx);
      const key = `${dx},${dy},${altOff ? 1 : 0}`;
      if (key === lastKey) return;
      lastKey = key;

      let candidateLayout: HomeLayout;
      let snapMode: 'move' | { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean };
      if (op.kind === 'move') {
        candidateLayout = moveHomeWidget(start, ids, id, dx, dy);
        snapMode = 'move';
      } else {
        const edges: ResizeEdges = {};
        if (op.edge.includes('start')) edges.left = dx;
        if (op.edge.includes('end')) edges.right = dx;
        if (op.edge.includes('top')) edges.top = dy;
        if (op.edge.includes('bottom')) edges.bottom = dy;
        candidateLayout = resizeHomeWidget(start, ids, id, edges);
        snapMode = {
          left: op.edge.includes('start'),
          right: op.edge.includes('end'),
          top: op.edge.includes('top'),
          bottom: op.edge.includes('bottom'),
        };
      }

      const rawEntry = candidateLayout.widgets.find(widget => widget.id === id)!;
      let finalEntry = rawEntry;
      let guides: SnapGuide[] = [];
      if (!altOff) {
        const thresholdX = 8 / colPx;
        const thresholdY = 8 / rowPx;
        const snapped = snapHomeRect(rawEntry, others, snapMode, thresholdX, thresholdY);
        finalEntry = { ...rawEntry, ...snapped.rect };
        guides = snapped.guides;
      }

      next = {
        version: 3,
        widgets: candidateLayout.widgets.map(entry => entry.id === id ? finalEntry : entry),
      };
      setPreview({
        id,
        entry: finalEntry,
        layout: next,
        rows: Math.max(...next.widgets.filter(widget => ids.has(widget.id) && !widget.hidden).map(({ y, h }) => y + h)),
        guides,
      });
    }

    function tick() {
      if (scroller) {
        const { top, bottom } = scroller.getBoundingClientRect();
        const edge = 48;
        const delta = Math.max(0, point.y - bottom + edge) - Math.max(0, top + edge - point.y);
        if (delta) scroller.scrollTop += Math.sign(delta) * Math.min(20, Math.abs(delta) / 3);
      }
      compute();
      frame = requestAnimationFrame(tick);
    }

    function track(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointer) return;
      point = { x: event.clientX, y: event.clientY };
      altOff = event.altKey;
      if (!started) {
        if (Math.hypot(point.x - startClient.x, point.y - startClient.y) < 4) return;
        started = true;
        tick();
        return;
      }
      compute();
    }

    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        stop();
        return;
      }
      if (event.key === 'Alt' && started) {
        altOff = event.type === 'keydown';
        compute();
      }
    }

    function finish(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointer) return;
      if (!started) {
        stop();
        return;
      }
      track(event);
      stop();
      if (JSON.stringify(next) !== JSON.stringify(start)) {
        focus.current = id + (op.kind === 'move' ? 'move' : 'resize');
        apply(next, id);
      }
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
    setSelectedId(id);
    handle.setPointerCapture(pointer);
    const options = { signal: listeners.signal };
    handle.addEventListener('pointermove', track, options);
    handle.addEventListener('pointerup', finish, options);
    handle.addEventListener('pointercancel', cancel, options);
    handle.addEventListener('lostpointercapture', cancel, options);
    window.addEventListener('keydown', onKey, { ...options, capture: true });
    window.addEventListener('keyup', onKey, { ...options, capture: true });
  }

  function setHidden(id: string, hide: boolean) {
    drag.current?.();
    const next = setHomeWidgetHidden(layout, ids, id, hide);
    focus.current = id + (hide ? 'add' : 'hide');
    if (hide) {
      if (selectedId === id) setSelectedId(null);
      commit(next, homeText.hiddenStatus(byId.get(id)!.title));
    } else {
      apply(next, id);
    }
  }

  async function save(next: HomeLayout, undoing = false) {
    if (!saved || !widgetsReady || saving || drag.current) return;
    const readyModules = new Set(readyLiveModules);
    const cleaned: HomeLayout = {
      version: 3,
      widgets: next.widgets.filter(entry => {
        if (ids.has(entry.id)) return true;
        const moduleId = entry.id.split('.')[0];
        if (moduleId === 'home') return true;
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
    setHistory([]);
    setSelectedId(null);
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
    <div className="home" ref={home} data-customizing={draft ? 'true' : undefined}>
      {!greetingVisible && (
        <h1 className="home-sr-only">
          {greeting}, <bdi>{name}</bdi>
        </h1>
      )}
      <div className="home-bar" ref={toolbar}>
        {draft ? <>
          <button className="button-primary" disabled={saving || !dirty} onClick={() => void save(draft)}>{homeText.save}</button>
          <button disabled={saving || history.length === 0} onClick={undoStep}>{homeText.undoStep}</button>
          <button disabled={saving} onClick={() => {
            drag.current?.();
            focus.current = '';
            setError('');
            setDraft(undefined);
            setHistory([]);
            setSelectedId(null);
          }}>{homeText.cancel}</button>
          <button disabled={saving} onClick={() => {
            drag.current?.();
            commit(mergeHomeLayout({ version: 3, widgets: draft.widgets.filter(({ id }) => !ids.has(id)) }, offered));
          }}>{homeText.reset}</button>
        </> : <>
          <button disabled={!saved || !widgetsReady || saving} onClick={() => {
            focus.current = '';
            announce('');
            setEntering(false);
            setHistory([]);
            setDraft(layout);
          }}>{homeText.customize}</button>
          {undo && <button disabled={saving} onClick={() => void save(undo, true)}>{homeText.undo}</button>}
        </>}
      </div>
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
        <div
          ref={grid}
          className="home-grid"
          data-wide={wide}
          data-dragging={preview ? 'true' : undefined}
          role="group"
          aria-label={homeText.widgetsLabel}
          style={wide ? { minBlockSize: gridHeight(rows + (preview ? 64 : 0)) } : undefined}
          onPointerDown={event => {
            if (event.target === grid.current) setSelectedId(null);
          }}
        >
          {visible.map((entry, index) => {
            const { id } = entry;
            const widget = byId.get(id)!;
            const hasCard = entry.card !== false;
            const hasTitle = entry.title !== false;
            function handle(mode: Handle, icon: ReactNode) {
              return (
                <button
                  ref={buttonRef(id, mode)}
                  className={`home-handle home-handle-${mode}`}
                  disabled={saving}
                  aria-label={homeText[mode](widget.title)}
                  title={homeText[mode](widget.title)}
                  aria-describedby="home-grid-keys"
                  onKeyDown={event => handleKey(event, id, mode)}
                  onPointerDown={event => {
                    event.stopPropagation();
                    startPointerOp(event, id, mode === 'move' ? { kind: 'move' } : { kind: 'resize', edge: 'bottom-end' });
                  }}
                >
                  {icon}
                </button>
              );
            }
            return (
              <WidgetCard
                key={id}
                widget={widget}
                position={positionFor(entry)}
                wide={wide}
                customizing={!!draft}
                selected={selectedId === id}
                zIndex={wide ? (selectedId === id ? layout.widgets.length + 20 : layerById.get(id)) : undefined}
                stagger={entering ? Math.min(index, 5) : undefined}
                onSelect={() => setSelectedId(id)}
                onMove={draft && wide && !saving ? event => startPointerOp(event, id, { kind: 'move' }) : undefined}
                onResizeEdge={draft && wide && !saving ? (event, edge) => startPointerOp(event, id, { kind: 'resize', edge }) : undefined}
                resize={draft && wide && handle('resize', '⤡')}
                toolbar={draft && <>
                  {wide && handle('move', <Icon name="move" />)}
                  <button
                    ref={buttonRef(id, 'card')}
                    disabled={saving}
                    aria-label={homeText.cardWidget(widget.title)}
                    title={homeText.cardWidget(widget.title)}
                    aria-pressed={hasCard}
                    onClick={() => {
                      focus.current = id + 'card';
                      commit(setHomeWidgetStyle(draft, ids, id, { card: !hasCard }));
                    }}
                  >
                    <Icon name="card" />
                  </button>
                  <button
                    ref={buttonRef(id, 'title')}
                    disabled={saving}
                    aria-label={homeText.titleWidget(widget.title)}
                    title={homeText.titleWidget(widget.title)}
                    aria-pressed={hasTitle}
                    onClick={() => {
                      focus.current = id + 'title';
                      commit(setHomeWidgetStyle(draft, ids, id, { title: !hasTitle }));
                    }}
                  >
                    <Icon name="heading" />
                  </button>
                  {wide && <>
                    <button
                      ref={buttonRef(id, 'front')}
                      disabled={saving}
                      aria-label={homeText.toFrontWidget(widget.title)}
                      title={homeText.toFrontWidget(widget.title)}
                      onClick={() => {
                        focus.current = id + 'front';
                        commit(reorderHomeWidget(draft, ids, id, 'front'));
                      }}
                    >
                      <Icon name="bring-front" />
                    </button>
                    <button
                      ref={buttonRef(id, 'back')}
                      disabled={saving}
                      aria-label={homeText.toBackWidget(widget.title)}
                      title={homeText.toBackWidget(widget.title)}
                      onClick={() => {
                        focus.current = id + 'back';
                        setSelectedId(null);
                        commit(reorderHomeWidget(draft, ids, id, 'back'));
                      }}
                    >
                      <Icon name="send-back" />
                    </button>
                  </>}
                  <button
                    ref={buttonRef(id, 'hide')}
                    disabled={saving}
                    aria-label={homeText.hideWidget(widget.title)}
                    title={homeText.hideWidget(widget.title)}
                    onClick={() => setHidden(id, true)}
                  >
                    <Icon name="close" />
                  </button>
                </>}
              />
            );
          })}
          {wide && preview && (
            <>
              <div className="home-drop-outline" aria-hidden="true" style={widgetPosition(preview.entry)} />
              {preview.guides.map((guide, i) => (
                <div
                  key={`${guide.axis}-${guide.value}-${i}`}
                  className={`home-snap-guide home-snap-guide-${guide.axis}`}
                  aria-hidden="true"
                  style={guidePosition(guide)}
                />
              ))}
            </>
          )}
        </div>
      ))}
      {draft && wide && <span id="home-grid-keys" hidden>{homeText.keys}</span>}
      {draft && hidden.length > 0 && (
        <section aria-labelledby="home-hidden-widgets">
          <h2 id="home-hidden-widgets">{homeText.hidden}</h2>
          <ul className="plain-list">
            {hidden.map(({ id }) => (
              <li key={id} className="home-widget-controls">
                <span>{byId.get(id)!.title}</span>
                <button ref={buttonRef(id, 'add')} disabled={saving} onClick={() => setHidden(id, false)}>
                  {homeText.add}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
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
