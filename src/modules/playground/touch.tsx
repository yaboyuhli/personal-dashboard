import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { motionOff } from '../../window/useGlide.ts';
import { Icon } from '../../window/icons.tsx';
import type { Part, Scalar } from './recipe.ts';
import { boardColumns, colorOf, fieldText, sliderCommit, textOf, type Context, type Entries } from './values.ts';
import { viewText } from './view-text.ts';

type ControlProps = {
  context: Context;
  locked: boolean;
  onState: (next: Record<string, Scalar>) => void;
};

function Arc({ radius, fraction }: { radius: number; fraction: number }) {
  return <g>
    <circle className="rv-arc-track" cx="50" cy="50" r={radius} />
    <circle className="rv-arc-fill" data-zero={fraction === 0 || undefined} cx="50" cy="50" r={radius} pathLength="100"
      strokeDasharray={`${fraction * 100} 100`} transform="rotate(-90 50 50)" />
  </g>;
}

const rangeKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown']);

export function Slider({ part, context, locked, onState }: ControlProps & { part: Extract<Part, { part: 'slider' }> }) {
  const id = useId();
  const [draft, setDraft] = useState<number>();
  const pending = useRef<number>(undefined);
  const pointer = useRef<{ id: number; angle: number; fraction: number } | null>(null);
  const typing = useRef(false);
  const { min, max, unit } = part;
  const step = part.step ?? 1;
  const steps = Math.round((max - min) / step);
  const stored = Math.min(max, Math.max(min, Number(context.state[part.state] ?? min)));
  const value = draft ?? stored;
  const display = textOf(context, unit ? [value, ' ', unit] : [value]);
  const dial = part.style === 'dial';

  function finish(save: boolean) {
    pointer.current = null;
    typing.current = false;
    const commit = sliderCommit(pending.current, locked, save);
    pending.current = commit.pending;
    if (commit.pending !== undefined) return;
    setDraft(undefined);
    if (commit.value !== undefined && commit.value !== context.state[part.state]) onState({ ...context.state, [part.state]: commit.value });
  }

  useLayoutEffect(() => {
    if (locked && (pointer.current || typing.current)) finish(true);
    else if (!locked && !pointer.current && !typing.current && pending.current !== undefined) finish(true);
  });

  function update(next: number) {
    pending.current = next;
    if (pointer.current || typing.current) setDraft(next);
    else finish(true);
  }

  function angle(event: PointerEvent<HTMLInputElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2);
  }

  return <div className="rv-slider">
    <label htmlFor={id} dir="auto">{part.name}</label>
    <div className={dial ? 'rv-dial' : 'rv-slider-line'}
      style={{ '--rv-instrument': colorOf(context, part.color ?? 'accent') } as CSSProperties}>
      {dial && <svg viewBox="0 0 100 100" aria-hidden="true">
        <Arc radius={44} fraction={(value - min) / (max - min)} />
        <circle className="rv-dial-handle" cx="50" cy="6" r="4"
          transform={`rotate(${360 * (value - min) / (max - min)} 50 50)`} />
      </svg>}
      <span className="rv-readout" aria-hidden="true">{display}</span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={locked}
        aria-valuetext={display}
        onChange={event => update(event.currentTarget.valueAsNumber)}
        onKeyDown={event => { if (rangeKeys.has(event.key)) typing.current = true; }}
        onKeyUp={event => { if (typing.current && rangeKeys.has(event.key)) finish(true); }}
        onBlur={() => { if (typing.current) finish(true); }}
        onPointerDown={event => {
          if (event.button !== 0 || pointer.current) return;
          const input = event.currentTarget;
          pointer.current = { id: event.pointerId, angle: angle(event), fraction: (value - min) / (max - min) };
          if (dial) {
            event.preventDefault();
            input.focus();
          }
          input.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const drag = pointer.current;
          if (!dial || drag?.id !== event.pointerId) return;
          const nextAngle = angle(event);
          const delta = nextAngle - drag.angle;
          drag.angle = nextAngle;
          drag.fraction = Math.max(0, Math.min(1, drag.fraction + Math.atan2(Math.sin(delta), Math.cos(delta)) / (2 * Math.PI)));
          const index = Math.round(drag.fraction * steps);
          update(index === steps ? max : Number((min + index * step).toPrecision(16)));
        }}
        onPointerUp={event => { if (pointer.current?.id === event.pointerId) finish(true); }}
        onPointerCancel={event => { if (pointer.current?.id === event.pointerId) finish(false); }}
        onLostPointerCapture={event => { if (pointer.current?.id === event.pointerId) finish(false); }}
      />
    </div>
  </div>;
}

export function Choice({ part, context, locked, onState }: ControlProps & { part: Extract<Part, { part: 'choice' }> }) {
  const name = useId();
  const selected = part.options.findIndex(option => option === context.state[part.state]);
  return <fieldset className="rv-choice" disabled={locked} role="radiogroup" aria-labelledby={name}>
    <legend id={name} dir="auto">{part.name}</legend>
    <div className="rv-segments" style={{ '--rv-segments': part.options.length } as CSSProperties}>
      <span className="rv-marker" aria-hidden="true" hidden={selected < 0}
        style={{ insetInlineStart: `${Math.max(0, selected) * 100 / part.options.length}%` }} />
      {part.options.map(option => <label key={option}>
        <input type="radio" name={name} checked={option === context.state[part.state]}
          onChange={() => onState({ ...context.state, [part.state]: option })} />
        <span dir="auto">{option}</span>
      </label>)}
    </div>
  </fieldset>;
}

function clockInterval(part: Part): number {
  if (part.part === 'clock') return part.seconds === false ? 60_000 : 1000;
  if ('parts' in part) return Math.min(Infinity, ...part.parts.map(clockInterval));
  return Infinity;
}

const ClockTime = createContext(new Date());

export function ClockProvider({ view, children }: { view: Part; children: ReactNode }) {
  const interval = clockInterval(view);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!Number.isFinite(interval)) return;
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const time = new Date();
      setNow(time);
      timer = window.setTimeout(tick, interval - time.getTime() % interval);
    }
    document.addEventListener('visibilitychange', tick);
    tick();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [interval]);
  return <ClockTime.Provider value={now}>{children}</ClockTime.Provider>;
}

export function Clock({ part }: { part: Extract<Part, { part: 'clock' }> }) {
  const now = useContext(ClockTime);
  const seconds = part.seconds !== false;
  const display = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined });
  return <div className="rv-clock" role="group" aria-label={part.name}>
    {part.style === 'rings' && <svg viewBox="0 0 100 100" aria-hidden="true">
      <Arc radius={47} fraction={(now.getHours() % 12 + now.getMinutes() / 60) / 12} />
      <Arc radius={43} fraction={now.getMinutes() / 60} />
      {seconds && <Arc radius={39} fraction={now.getSeconds() / 60} />}
    </svg>}
    <time className="rv-readout">{display}</time>
  </div>;
}

export function burst(layer: HTMLElement, trigger: Element, random = Math.random) {
  if (motionOff()) return;
  layer.replaceChildren();
  const box = trigger.getBoundingClientRect();
  const area = layer.getBoundingClientRect();
  const x = box.left + box.width / 2 - area.left;
  const y = box.top + box.height / 2 - area.top;
  const colors = ['var(--accent)', 'var(--danger)', 'var(--text-primary)', 'var(--text-secondary)'];
  for (let index = 0; index < 24; index++) {
    const piece = document.createElement('i');
    const angle = random() * 2 * Math.PI;
    const distance = 45 + random() * 105;
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    piece.style.background = colors[index % colors.length];
    layer.append(piece);
    const animation = piece.animate([
      { transform: 'translate(0, 0)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance + 20}px) rotate(160deg)`, opacity: 0 },
    ], { duration: 600 + random() * 400, easing: 'ease-out' });
    void animation.finished.then(() => piece.remove(), () => piece.remove());
  }
}

type BoardDrag = {
  pointer: number;
  entry: string;
  from: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  touch: boolean;
  hold?: number;
  card: HTMLLIElement;
  ghost?: HTMLElement;
  box?: DOMRect;
};

export function Board({ part, context, locked, onEdit, onRemove, setSaving }: {
  part: Extract<Part, { part: 'board' }>;
  context: Context;
  locked: boolean;
  onEdit: (entry: string, values: Record<string, Scalar>) => Promise<boolean>;
  onRemove: (entry: string) => Promise<boolean>;
  setSaving: (saving: boolean) => void;
}) {
  const columns = boardColumns(context, part);
  const name = useId();
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<BoardDrag | null>(null);
  const frame = useRef(0);
  const [active, setActive] = useState<string>();
  const [over, setOver] = useState<number>();
  const [failed, setFailed] = useState(false);
  const keyboardMove = useRef<{ entry: string; from: number } | null>(null);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current) return;
      event.preventDefault();
      event.stopPropagation();
      clearDrag();
    };
    const touchMove = (event: TouchEvent) => {
      if (drag.current?.touch && drag.current.active && event.cancelable) event.preventDefault();
    };
    const menu = (event: MouseEvent) => {
      if (drag.current?.touch && drag.current.card.contains(event.target as Node)) event.preventDefault();
    };
    window.addEventListener('keydown', escape, true);
    window.addEventListener('touchmove', touchMove, { passive: false });
    window.addEventListener('contextmenu', menu);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('touchmove', touchMove);
      window.removeEventListener('contextmenu', menu);
      releaseDrag();
    };
  }, []);
  useLayoutEffect(() => {
    if (locked && drag.current) clearDrag();
    const move = keyboardMove.current;
    if (!move || locked) return;
    const select = Array.from(board.current!.querySelectorAll('select')).find(control => control.dataset.entry === move.entry);
    if (document.activeElement === document.body) (select ?? board.current)?.focus();
    if (failed || !select || targetColumn(select) !== move.from) keyboardMove.current = null;
  });

  function targetColumn(element: Element) {
    return Number(element.closest<HTMLElement>('[data-board-column]')?.dataset.boardColumn);
  }

  function target(x: number, y: number) {
    const column = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-board-column]');
    if (column && column.parentElement === board.current) return targetColumn(column);
  }

  function scrollDrag() {
    const current = drag.current;
    const surface = board.current;
    if (!current?.active || !surface) return;
    const box = surface.getBoundingClientRect();
    const edge = (value: number, low: number, high: number) =>
      value < low + 28 ? -8 : value > high - 28 ? 8 : 0;
    if (current.x >= box.left - 28 && current.x <= box.right + 28 && current.y >= box.top - 28 && current.y <= box.bottom + 28) {
      surface.scrollBy(edge(current.x, box.left, box.right), edge(current.y, box.top, box.bottom));
    }
    const next = target(current.x, current.y);
    setOver(next === current.from ? undefined : next);
    frame.current = requestAnimationFrame(scrollDrag);
  }

  async function save(work: () => Promise<boolean>) {
    if (locked) return;
    setFailed(false);
    setSaving(true);
    try {
      setFailed(!await work());
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  function move(entry: string, from: number, to: number | undefined) {
    if (to === undefined || to === from || !columns[to]) return;
    void save(() => onEdit(entry, { [part.column]: columns[to].label }));
  }

  function releaseDrag() {
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    window.clearTimeout(current.hold);
    current.ghost?.remove();
    cancelAnimationFrame(frame.current);
    if (current.card.hasPointerCapture(current.pointer)) current.card.releasePointerCapture(current.pointer);
  }

  function clearDrag() {
    releaseDrag();
    setActive(undefined);
    setOver(undefined);
  }

  function stopDrag(event: PointerEvent, drop: boolean) {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    clearDrag();
    if (drop && current.active) move(current.entry, current.from, target(event.clientX, event.clientY));
  }

  function positionGhost(current: BoardDrag) {
    if (!current.ghost || !current.box) return;
    current.ghost.style.left = `${current.box.left + current.x - current.startX}px`;
    current.ghost.style.top = `${current.box.top + current.y - current.startY}px`;
  }

  function lift(current: BoardDrag) {
    current.active = true;
    current.box = current.card.getBoundingClientRect();
    const ghost = current.card.cloneNode(true) as HTMLElement;
    ghost.querySelector('.rv-board-controls')?.remove();
    ghost.classList.add('rv-board-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${current.box.width}px`;
    ghost.style.minHeight = `${current.box.height}px`;
    current.ghost = ghost;
    positionGhost(current);
    document.body.append(ghost);
    if (!motionOff()) ghost.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.035)' }], {
      duration: 120, easing: 'ease-out',
    });
    setActive(current.entry);
    scrollDrag();
  }

  function card(entry: Entries[number], index: number) {
    const title = fieldText(context, part.of, part.title, entry.values[part.title] ?? null) || viewText.emptyDay;
    const details = part.details?.map(field => fieldText(context, part.of, field, entry.values[field] ?? null)).filter(Boolean).join(', ');
    return <li key={entry.id} className="rv-board-card" data-dragging={active === entry.id || undefined}
      onPointerDown={event => {
        if (locked || event.button !== 0 || drag.current || (event.target as Element).closest('button, select')) return;
        const { pointerId, clientX, clientY } = event;
        const current: BoardDrag = { pointer: pointerId, entry: entry.id, from: index, startX: clientX, startY: clientY,
          x: clientX, y: clientY, active: false, touch: event.pointerType === 'touch', card: event.currentTarget };
        drag.current = current;
        event.currentTarget.setPointerCapture(pointerId);
        if (current.touch) current.hold = window.setTimeout(() => lift(current), 300);
      }}
      onPointerMove={event => {
        const current = drag.current;
        if (current?.pointer !== event.pointerId) return;
        current.x = event.clientX;
        current.y = event.clientY;
        if (!current.active && Math.hypot(current.x - current.startX, current.y - current.startY) >= 6) {
          if (current.touch) clearDrag();
          else lift(current);
        }
        positionGhost(current);
      }}
      onPointerUp={event => stopDrag(event, true)}
      onPointerCancel={event => stopDrag(event, false)}
      onLostPointerCapture={event => stopDrag(event, false)}>
      <div className="rv-board-copy">
        <strong dir="auto">{title}</strong>
        {details && <small dir="auto">{details}</small>}
      </div>
      <div className="rv-board-controls">
        <label className="rv-board-move" title={viewText.moveItem(title)}>
          <Icon name="list-check" />
          <select value="" aria-label={viewText.moveItem(title)} data-entry={entry.id} disabled={locked}
            onChange={event => {
              keyboardMove.current = { entry: entry.id, from: index };
              move(entry.id, index, Number(event.currentTarget.value));
            }}>
            <option value="" disabled>{viewText.move}</option>
            {columns.map(({ label }, to) => to !== index && <option key={label} value={to}>{label}</option>)}
          </select>
        </label>
        {part.can_remove && <button type="button" disabled={locked} aria-label={viewText.removeItem(title)}
          title={viewText.removeItem(title)} onClick={() => void save(() => onRemove(entry.id))}><Icon name="close" /></button>}
      </div>
    </li>;
  }

  return <section className="rv-board-region" aria-labelledby={name}>
    <div id={name} dir="auto">{part.name}</div>
    {failed && <p role="alert">{viewText.saveFailed}</p>}
    <div className="rv-board" ref={board} tabIndex={0} aria-labelledby={name}
      style={{ '--rv-columns': columns.length } as CSSProperties}>
      {columns.map(({ label, entries }, index) =>
        <section key={label} data-board-column={index} data-over={over === index || undefined} aria-label={label}>
          <h4 dir="auto">{label} <span>{entries.length}</span></h4>
          <ul>{entries.map(entry => card(entry, index))}</ul>
        </section>)}
    </div>
  </section>;
}
