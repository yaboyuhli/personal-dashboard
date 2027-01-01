import { z } from 'zod';

export const widgetSizes = ['small', 'medium', 'large'] as const;
export type WidgetSize = typeof widgetSizes[number];
export const homeLayoutLimit = 200;
export const homeColumns = 12;
export const homeRowRem = 2;

type Cells = { x: number; y: number; w: number; h: number };
export type HomeLayoutEntry = Cells & { id: string; hidden: boolean };
export type HomeLayout = { version: 2; widgets: HomeLayoutEntry[] };
export type WidgetFootprint = WidgetSize | { w: number; h: number };
type OfferedWidget = { id: string; size: WidgetFootprint };

export const defaultHomeLayout: HomeLayout = { version: 2, widgets: [] };
const widths = { small: 4, medium: 6, large: 12 };
const heights = { small: 8, medium: 12, large: 12 };
const widgetId = z.string().regex(/^[a-z][a-z0-9]*\.[\s\S]*\S[\s\S]*$/);
const entry = z.strictObject({
  id: widgetId,
  x: z.int().min(0),
  y: z.int().min(0),
  w: z.int().min(1),
  h: z.int().min(1),
  hidden: z.boolean(),
});

function unique(entries: readonly { id: string }[]) {
  return new Set(entries.map(({ id }) => id)).size === entries.length;
}

function overlaps(a: Cells, b: Cells) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function inside({ x, y, w, h }: Cells) {
  return [x, y, w, h, y + h].every(Number.isSafeInteger)
    && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= homeColumns;
}

export const homeLayoutSchema = z.strictObject({
  version: z.literal(2),
  widgets: z.array(entry).max(homeLayoutLimit),
}).refine(({ widgets }) => unique(widgets) && widgets.every((widget, index) =>
  inside(widget) && (widget.hidden || !widgets.slice(0, index).some(other => !other.hidden && overlaps(widget, other)))));

const legacyLayout = z.array(z.strictObject({
  id: widgetId,
  size: z.enum(widgetSizes),
  hidden: z.boolean(),
})).max(homeLayoutLimit).refine(unique);

export function compareHomePosition(a: Cells, b: Cells) {
  return a.y - b.y || a.x - b.x;
}

function firstFree({ w, h }: Pick<Cells, 'w' | 'h'>, placed: readonly Cells[]): Cells {
  let y = 0;
  while (true) {
    let next = Infinity;
    for (let x = 0; x + w <= homeColumns; x++) {
      const candidate = { x, y, w, h };
      const blocked = placed.find(other => overlaps(candidate, other));
      if (!blocked) return candidate;
      next = Math.min(next, blocked.y + blocked.h);
    }
    // Every column is blocked until at least one of these obstacles ends.
    y = next;
  }
}

export function readHomeLayout(input: unknown): HomeLayout | undefined {
  const current = homeLayoutSchema.safeParse(input);
  if (current.success) return current.data;
  const old = legacyLayout.safeParse(input);
  if (!old.success) return;
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return { version: 2, widgets: old.data.map(({ id, size, hidden }) => {
    const w = widths[size];
    const h = heights[size];
    const wrap = x + w > homeColumns;
    const widget = { id, x: wrap ? 0 : x, y: wrap ? y + rowHeight : y, w, h, hidden };
    if (!hidden) {
      x = widget.x + w;
      y = widget.y;
      rowHeight = wrap ? h : Math.max(rowHeight, h);
    }
    return widget;
  }) };
}

function footprint(size: WidgetFootprint): Pick<Cells, 'w' | 'h'> {
  if (typeof size === 'string') return { w: widths[size], h: heights[size] };
  return {
    w: Math.max(1, Math.min(homeColumns, Math.trunc(size.w) || 1)),
    h: Math.max(1, Math.trunc(size.h) || 1),
  };
}

export function mergeHomeLayout(saved: HomeLayout, widgets: readonly OfferedWidget[]): HomeLayout {
  const known = new Set(saved.widgets.map(({ id }) => id));
  const offered = new Set(widgets.map(({ id }) => id));
  const placed = saved.widgets.filter(widget => offered.has(widget.id) && !widget.hidden);
  const added = widgets.filter(({ id }) => !known.has(id)).map(({ id, size }) => {
    const widget = { id, hidden: false, ...firstFree(footprint(size), placed) };
    placed.push(widget);
    return widget;
  });
  return keepUnavailable([...saved.widgets, ...added], offered);
}

function keepUnavailable(widgets: HomeLayoutEntry[], ids: ReadonlySet<string>): HomeLayout {
  const placed = widgets.filter(widget => ids.has(widget.id) && !widget.hidden);
  // Reserve active widgets first, then keep every unavailable widget whose spot still fits.
  const displaced = new Set(widgets.filter(widget => !ids.has(widget.id) && !widget.hidden
    && placed.some(other => overlaps(widget, other))));
  placed.push(...widgets.filter(widget => !ids.has(widget.id) && !widget.hidden && !displaced.has(widget)));
  return { version: 2, widgets: widgets.map(widget => {
    if (!displaced.has(widget)) return widget;
    const next = { ...widget, ...firstFree(widget, placed) };
    placed.push(next);
    return next;
  }) };
}

export function setHomeWidgetHidden(layout: HomeLayout, ids: ReadonlySet<string>, id: string, hidden: boolean): HomeLayout {
  const widget = layout.widgets.find(entry => entry.id === id && ids.has(id));
  if (!widget || widget.hidden === hidden) return layout;
  const placed = layout.widgets.filter(entry => ids.has(entry.id) && !entry.hidden);
  const next = { ...widget, ...(hidden ? {} : firstFree(widget, placed)), hidden };
  return keepUnavailable(layout.widgets.map(entry => entry.id === id ? next : entry), ids);
}

export function changeHomeWidget(
  layout: HomeLayout, ids: ReadonlySet<string>, id: string, mode: 'move' | 'resize', dx: number, dy: number,
): HomeLayout {
  const widget = layout.widgets.find(entry => entry.id === id && !entry.hidden && ids.has(id));
  if (!widget || !Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)) return layout;
  const target = mode === 'move' ? {
    ...widget,
    x: Math.max(0, Math.min(homeColumns - widget.w, widget.x + dx)),
    y: Math.max(0, widget.y + dy),
  } : {
    ...widget,
    w: Math.max(1, Math.min(homeColumns - widget.x, widget.w + dx)),
    h: Math.max(1, widget.h + dy),
  };
  if (!inside(target)) return layout;
  const active = layout.widgets.filter(entry => entry.id !== id && ids.has(entry.id) && !entry.hidden)
    .sort(compareHomePosition);
  const placed = [target];
  for (const entry of active) {
    let next = entry;
    for (let obstacle = placed.find(other => overlaps(next, other)); obstacle;
      obstacle = placed.find(other => overlaps(next, other))) {
      next = { ...next, y: obstacle.y + obstacle.h };
    }
    if (!inside(next)) return layout;
    placed.push(next);
  }
  const positions = new Map(placed.map(entry => [entry.id, entry]));
  return keepUnavailable(layout.widgets.map(entry => positions.get(entry.id) ?? entry), ids);
}
