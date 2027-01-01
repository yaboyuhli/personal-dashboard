import { z } from 'zod';

export const widgetSizes = ['small', 'medium', 'large'] as const;
export type WidgetSize = typeof widgetSizes[number];
export const homeLayoutLimit = 200;
export const homeColumns = 12;
export const homeRowRem = 2;
export const homeColumnScale = 10;
export const homeRowScale = 8;
export const homeFineColumns = homeColumns * homeColumnScale;
export const homeFineRowRem = homeRowRem / homeRowScale;
export const homeMinWidth = 4;
export const homeMinHeight = 16;
export const homeMaxRows = 4000;
export const homeGreetingId = 'home.greeting';
export const homeGreetingHeight = 32;

export type Cells = { x: number; y: number; w: number; h: number };
export type HomeLayoutEntry = Cells & {
  id: string;
  hidden: boolean;
  card?: false;
  title?: false;
};
export type HomeLayout = { version: 3; widgets: HomeLayoutEntry[] };
export type WidgetFootprint = WidgetSize | { w: number; h: number };
export type OfferedWidget = {
  id: string;
  size: WidgetFootprint;
  card?: false;
  title?: false;
};
export type ResizeEdges = {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
};
export type SnapGuide = { axis: 'x' | 'y'; value: number };

export const defaultHomeLayout: HomeLayout = { version: 3, widgets: [] };
const widths = { small: 4, medium: 6, large: 12 };
const heights = { small: 8, medium: 12, large: 12 };
const widgetId = z.string().regex(/^[a-z][a-z0-9]*\.[\s\S]*\S[\s\S]*$/);

const entryV3 = z.strictObject({
  id: widgetId,
  x: z.int().min(0),
  y: z.int().min(0),
  w: z.int().min(homeMinWidth),
  h: z.int().min(homeMinHeight),
  hidden: z.boolean(),
  card: z.literal(false).optional(),
  title: z.literal(false).optional(),
});

const entryV2 = z.strictObject({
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

function insideV2({ x, y, w, h }: Cells) {
  return [x, y, w, h, y + h].every(Number.isSafeInteger)
    && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= homeColumns;
}

function inside({ x, y, w, h }: Cells) {
  return [x, y, w, h, x + w, y + h].every(Number.isSafeInteger)
    && x >= 0 && y >= 0 && w >= homeMinWidth && h >= homeMinHeight
    && x + w <= homeFineColumns && y + h <= homeMaxRows;
}

export const homeLayoutSchema = z.strictObject({
  version: z.literal(3),
  widgets: z.array(entryV3).max(homeLayoutLimit),
}).refine(({ widgets }) => unique(widgets) && widgets.every(inside));

const layoutV2Schema = z.strictObject({
  version: z.literal(2),
  widgets: z.array(entryV2).max(homeLayoutLimit),
}).refine(({ widgets }) => unique(widgets) && widgets.every((widget, index) =>
  insideV2(widget) && (widget.hidden || !widgets.slice(0, index).some(other => !other.hidden && overlaps(widget, other)))));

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
  while (y + h <= homeMaxRows) {
    let next = Infinity;
    let x = 0;
    while (x + w <= homeFineColumns) {
      const candidate = { x, y, w, h };
      const blocked = placed.find(other => overlaps(candidate, other));
      if (!blocked) return candidate;
      next = Math.min(next, blocked.y + blocked.h);
      x = blocked.x + blocked.w;
    }
    y = Number.isFinite(next) ? next : y + 1;
  }
  return { x: 0, y: Math.max(0, homeMaxRows - h), w, h };
}

function upgradeV2Entries(entries: readonly (Cells & { id: string; hidden: boolean })[]): HomeLayout {
  const hasGreeting = entries.some(({ id }) => id === homeGreetingId);
  const addGreeting = !hasGreeting && entries.length > 0 && entries.length < homeLayoutLimit;
  const shift = addGreeting ? homeGreetingHeight : 0;
  const maxUpgradedHeight = 1000;

  const converted = entries.map(item => ({
    id: item.id,
    x: item.x * homeColumnScale,
    rawY: item.y * homeRowScale + shift,
    w: Math.min(homeFineColumns, Math.max(homeMinWidth, item.w * homeColumnScale)),
    h: Math.min(maxUpgradedHeight, Math.max(homeMinHeight, item.h * homeRowScale)),
    hidden: item.hidden,
  }));

  // Keep visible entries completely independent of hidden ones.
  const visible = converted.filter(item => !item.hidden);
  const visiblePositions = new Map<string, number>();
  const visibleOverflows = visible.some(item => item.rawY + item.h > homeMaxRows);
  if (!visibleOverflows) {
    for (const item of visible) visiblePositions.set(item.id, item.rawY);
  } else {
    const ordered = [...visible].sort((a, b) => a.rawY - b.rawY || a.x - b.x);
    const placed: Cells[] = [];
    for (const item of ordered) {
      let y = Math.max(0, Math.min(homeMaxRows - item.h, item.rawY));
      for (const other of placed) {
        if (item.x < other.x + other.w && other.x < item.x + item.w && y < other.y + other.h && other.y < y + item.h) {
          y = Math.min(homeMaxRows - item.h, other.y + other.h);
        }
      }
      const rect = { x: item.x, y, w: item.w, h: item.h };
      placed.push(rect);
      visiblePositions.set(item.id, y);
    }
  }

  const upgraded: HomeLayoutEntry[] = [];
  if (addGreeting) {
    upgraded.push({
      id: homeGreetingId,
      x: 0,
      y: 0,
      w: homeFineColumns,
      h: homeGreetingHeight,
      hidden: false,
      title: false,
    });
  }
  for (const item of converted) {
    const y = item.hidden
      ? Math.max(0, Math.min(homeMaxRows - item.h, item.rawY))
      : visiblePositions.get(item.id)!;
    upgraded.push({
      id: item.id,
      x: item.x,
      y,
      w: item.w,
      h: item.h,
      hidden: item.hidden,
    });
  }
  return { version: 3, widgets: upgraded };
}

export function readHomeLayout(input: unknown): HomeLayout | undefined {
  const current = homeLayoutSchema.safeParse(input);
  if (current.success) return current.data;
  const v2 = layoutV2Schema.safeParse(input);
  if (v2.success) return upgradeV2Entries(v2.data.widgets);
  const old = legacyLayout.safeParse(input);
  if (!old.success) return;
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  const v2Widgets = old.data.map(({ id, size, hidden }) => {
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
  });
  return upgradeV2Entries(v2Widgets);
}

export function footprint(size: WidgetFootprint): Pick<Cells, 'w' | 'h'> {
  if (typeof size === 'string') {
    return { w: widths[size] * homeColumnScale, h: heights[size] * homeRowScale };
  }
  return {
    w: Math.max(homeMinWidth, Math.min(homeFineColumns, (Math.trunc(size.w) || 1) * homeColumnScale)),
    h: Math.max(homeMinHeight, Math.min(homeMaxRows, (Math.trunc(size.h) || 1) * homeRowScale)),
  };
}

export function mergeHomeLayout(saved: HomeLayout, widgets: readonly OfferedWidget[]): HomeLayout {
  const known = new Set(saved.widgets.map(({ id }) => id));
  const offered = new Set(widgets.map(({ id }) => id));
  const placed: Cells[] = saved.widgets.filter(widget => offered.has(widget.id) && !widget.hidden);
  const room = Math.max(0, homeLayoutLimit - saved.widgets.length);
  const added = widgets.filter(({ id }) => !known.has(id)).slice(0, room).map(({ id, size, card, title }) => {
    const pos = firstFree(footprint(size), placed);
    const widget: HomeLayoutEntry = {
      id,
      ...pos,
      hidden: false,
      ...(card === false ? { card: false as const } : {}),
      ...(title === false ? { title: false as const } : {}),
    };
    placed.push(widget);
    return widget;
  });
  return { version: 3, widgets: [...saved.widgets, ...added] };
}

export function setHomeWidgetHidden(layout: HomeLayout, ids: ReadonlySet<string>, id: string, hidden: boolean): HomeLayout {
  const widget = layout.widgets.find(entry => entry.id === id && ids.has(id));
  if (!widget || widget.hidden === hidden) return layout;
  const placed = layout.widgets.filter(entry => ids.has(entry.id) && !entry.hidden);
  const next: HomeLayoutEntry = { ...widget, ...(hidden ? {} : firstFree(widget, placed)), hidden };
  return { version: 3, widgets: layout.widgets.map(entry => entry.id === id ? next : entry) };
}

export function moveHomeWidget(layout: HomeLayout, ids: ReadonlySet<string>, id: string, dx: number, dy: number): HomeLayout {
  const widget = layout.widgets.find(entry => entry.id === id && !entry.hidden && ids.has(id));
  if (!widget || !Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)) return layout;
  const target: HomeLayoutEntry = {
    ...widget,
    x: Math.max(0, Math.min(homeFineColumns - widget.w, widget.x + dx)),
    y: Math.max(0, Math.min(homeMaxRows - widget.h, widget.y + dy)),
  };
  if (!inside(target)) return layout;
  return { version: 3, widgets: layout.widgets.map(entry => entry.id === id ? target : entry) };
}

export function resizeHomeWidget(layout: HomeLayout, ids: ReadonlySet<string>, id: string, edges: ResizeEdges): HomeLayout {
  const widget = layout.widgets.find(entry => entry.id === id && !entry.hidden && ids.has(id));
  if (!widget) return layout;
  const dl = edges.left ?? 0;
  const dr = edges.right ?? 0;
  const dt = edges.top ?? 0;
  const db = edges.bottom ?? 0;
  if (![dl, dr, dt, db].every(Number.isSafeInteger)) return layout;

  let x = widget.x;
  let w = widget.w;
  let y = widget.y;
  let h = widget.h;

  if (dl !== 0) {
    const right = widget.x + widget.w;
    x = Math.max(0, Math.min(right - homeMinWidth, widget.x + dl));
    w = right - x;
  }
  if (dr !== 0) {
    w = Math.max(homeMinWidth, Math.min(homeFineColumns - x, w + dr));
  }
  if (dt !== 0) {
    const bottom = widget.y + widget.h;
    y = Math.max(0, Math.min(bottom - homeMinHeight, widget.y + dt));
    h = bottom - y;
  }
  if (db !== 0) {
    h = Math.max(homeMinHeight, Math.min(homeMaxRows - y, h + db));
  }

  const target: HomeLayoutEntry = { ...widget, x, y, w, h };
  if (!inside(target)) return layout;
  return { version: 3, widgets: layout.widgets.map(entry => entry.id === id ? target : entry) };
}

export function changeHomeWidget(
  layout: HomeLayout, ids: ReadonlySet<string>, id: string, mode: 'move' | 'resize', dx: number, dy: number,
): HomeLayout {
  return mode === 'move'
    ? moveHomeWidget(layout, ids, id, dx, dy)
    : resizeHomeWidget(layout, ids, id, { right: dx, bottom: dy });
}

export function setHomeWidgetStyle(
  layout: HomeLayout, ids: ReadonlySet<string>, id: string, patch: { card?: boolean; title?: boolean },
): HomeLayout {
  const widget = layout.widgets.find(entry => entry.id === id && ids.has(id));
  if (!widget) return layout;
  const next: HomeLayoutEntry = { ...widget };
  if (patch.card !== undefined) {
    if (patch.card) delete next.card;
    else next.card = false;
  }
  if (patch.title !== undefined) {
    if (patch.title) delete next.title;
    else next.title = false;
  }
  return { version: 3, widgets: layout.widgets.map(entry => entry.id === id ? next : entry) };
}

export function reorderHomeWidget(
  layout: HomeLayout, ids: ReadonlySet<string>, id: string, to: 'front' | 'back',
): HomeLayout {
  const index = layout.widgets.findIndex(entry => entry.id === id && ids.has(id));
  if (index === -1) return layout;
  const entry = layout.widgets[index];
  const rest = layout.widgets.filter((_, i) => i !== index);
  const widgets = to === 'front' ? [...rest, entry] : [entry, ...rest];
  return { version: 3, widgets };
}

export function snapHomeRect(
  rect: Cells,
  others: readonly Cells[],
  mode: 'move' | { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean },
  thresholdX: number,
  thresholdY: number,
): { rect: Cells; guides: SnapGuide[] } {
  const xTargets = [0, homeFineColumns / 2, homeFineColumns];
  const yTargets = [0];
  for (const other of others) {
    xTargets.push(other.x, other.x + other.w / 2, other.x + other.w);
    yTargets.push(other.y, other.y + other.h / 2, other.y + other.h);
  }

  let { x, y, w, h } = rect;
  const guides: SnapGuide[] = [];

  if (mode === 'move') {
    let bestDx = Infinity;
    let bestXGuide: number | undefined;
    for (const target of xTargets) {
      for (const anchor of [x, x + w / 2, x + w]) {
        const diff = target - anchor;
        if (Math.abs(diff) <= thresholdX && Math.abs(diff) < Math.abs(bestDx)) {
          const candidateX = Math.round(x + diff);
          if (candidateX >= 0 && candidateX + w <= homeFineColumns) {
            bestDx = diff;
            bestXGuide = target;
          }
        }
      }
    }
    if (bestXGuide !== undefined) {
      x = Math.round(x + bestDx);
      guides.push({ axis: 'x', value: bestXGuide });
    }

    let bestDy = Infinity;
    let bestYGuide: number | undefined;
    for (const target of yTargets) {
      for (const anchor of [y, y + h / 2, y + h]) {
        const diff = target - anchor;
        if (Math.abs(diff) <= thresholdY && Math.abs(diff) < Math.abs(bestDy)) {
          const candidateY = Math.round(y + diff);
          if (candidateY >= 0 && candidateY + h <= homeMaxRows) {
            bestDy = diff;
            bestYGuide = target;
          }
        }
      }
    }
    if (bestYGuide !== undefined) {
      y = Math.round(y + bestDy);
      guides.push({ axis: 'y', value: bestYGuide });
    }
  } else {
    if (mode.left) {
      let best = Infinity;
      let guide: number | undefined;
      for (const target of xTargets) {
        const diff = target - x;
        if (Math.abs(diff) <= thresholdX && Math.abs(diff) < Math.abs(best)) {
          const nextX = Math.round(target);
          const nextW = x + w - nextX;
          if (nextX >= 0 && nextW >= homeMinWidth) {
            best = diff;
            guide = target;
          }
        }
      }
      if (guide !== undefined) {
        const nextX = Math.round(guide);
        w = x + w - nextX;
        x = nextX;
        guides.push({ axis: 'x', value: guide });
      }
    } else if (mode.right) {
      let best = Infinity;
      let guide: number | undefined;
      for (const target of xTargets) {
        const diff = target - (x + w);
        if (Math.abs(diff) <= thresholdX && Math.abs(diff) < Math.abs(best)) {
          const nextW = Math.round(target) - x;
          if (nextW >= homeMinWidth && x + nextW <= homeFineColumns) {
            best = diff;
            guide = target;
          }
        }
      }
      if (guide !== undefined) {
        w = Math.round(guide) - x;
        guides.push({ axis: 'x', value: guide });
      }
    }

    if (mode.top) {
      let best = Infinity;
      let guide: number | undefined;
      for (const target of yTargets) {
        const diff = target - y;
        if (Math.abs(diff) <= thresholdY && Math.abs(diff) < Math.abs(best)) {
          const nextY = Math.round(target);
          const nextH = y + h - nextY;
          if (nextY >= 0 && nextH >= homeMinHeight) {
            best = diff;
            guide = target;
          }
        }
      }
      if (guide !== undefined) {
        const nextY = Math.round(guide);
        h = y + h - nextY;
        y = nextY;
        guides.push({ axis: 'y', value: guide });
      }
    } else if (mode.bottom) {
      let best = Infinity;
      let guide: number | undefined;
      for (const target of yTargets) {
        const diff = target - (y + h);
        if (Math.abs(diff) <= thresholdY && Math.abs(diff) < Math.abs(best)) {
          const nextH = Math.round(target) - y;
          if (nextH >= homeMinHeight && y + nextH <= homeMaxRows) {
            best = diff;
            guide = target;
          }
        }
      }
      if (guide !== undefined) {
        h = Math.round(guide) - y;
        guides.push({ axis: 'y', value: guide });
      }
    }
  }

  return { rect: { x, y, w, h }, guides };
}
