export const widgetSizes = ['small', 'medium', 'large'] as const;
export type WidgetSize = typeof widgetSizes[number];
export type HomeLayoutEntry = { id: string; size: WidgetSize; hidden: boolean };
export type HomeLayout = HomeLayoutEntry[];
export const homeLayoutLimit = 200;

export function mergeHomeLayout(saved: HomeLayout, widgets: readonly { id: string; size: WidgetSize }[]): HomeLayout {
  const known = new Set(saved.map(({ id }) => id));
  return [...saved, ...widgets.filter(({ id }) => !known.has(id))
    .map(({ id, size }) => ({ id, size, hidden: false }))];
}
