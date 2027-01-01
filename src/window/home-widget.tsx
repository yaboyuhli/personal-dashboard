import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import {
  homeColumnScale, homeFineColumns, homeFineRowRem, homeRowScale,
  type Cells, type HomeLayoutEntry, type SnapGuide, type WidgetFootprint,
} from '../shared/home-layout.ts';

export interface HomeWidget {
  id: string;
  title: string;
  size: WidgetFootprint;
  content: ReactNode;
  card?: false;
  titleDefault?: false;
}

export type ResizeEdge =
  | 'top' | 'bottom' | 'start' | 'end'
  | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end';

const resizeEdges: readonly ResizeEdge[] = [
  'top', 'bottom', 'start', 'end',
  'top-start', 'top-end', 'bottom-start', 'bottom-end',
];

export function rowOffset(rows: number) {
  return rows * homeFineRowRem;
}

export function gridHeight(rows: number) {
  return `calc(${rowOffset(rows)}rem - var(--space-5))`;
}

export function widgetPosition({ x, y, w, h }: Cells, zIndex?: number): CSSProperties {
  return {
    insetInlineStart: `calc(${100 * x / homeFineColumns}% + ${x / homeFineColumns} * var(--space-5))`,
    insetBlockStart: `${rowOffset(y)}rem`,
    inlineSize: `calc(${100 * w / homeFineColumns}% - ${1 - w / homeFineColumns} * var(--space-5))`,
    blockSize: gridHeight(h),
    ...(zIndex !== undefined ? { zIndex } : {}),
  };
}

export function guidePosition(guide: SnapGuide): CSSProperties {
  if (guide.axis === 'x') {
    return {
      insetInlineStart: `calc(${100 * guide.value / homeFineColumns}% + ${guide.value / homeFineColumns} * var(--space-5))`,
    };
  }
  return {
    insetBlockStart: `${rowOffset(guide.value)}rem`,
  };
}

export function WidgetCard({
  widget,
  toolbar,
  resize,
  onMove,
  onResizeEdge,
  onSelect,
  position,
  wide,
  customizing,
  selected,
  zIndex,
  stagger,
}: {
  widget: HomeWidget;
  toolbar?: ReactNode;
  resize?: ReactNode;
  onMove?: (event: PointerEvent<HTMLElement>) => void;
  onResizeEdge?: (event: PointerEvent<HTMLElement>, edge: ResizeEdge) => void;
  onSelect?: () => void;
  position: HomeLayoutEntry;
  wide: boolean;
  customizing: boolean;
  selected: boolean;
  zIndex?: number;
  stagger?: number;
}) {
  const headingId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const hasCard = position.card !== false;
  const hasTitle = position.title !== false;
  const canDrag = customizing && wide && !!onMove;
  const focusable = !customizing && (hasCard || scrollable);

  useLayoutEffect(() => {
    if (hasCard) {
      setScrollable(false);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const check = () => {
      const canScroll = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
      setScrollable(prev => prev === canScroll ? prev : canScroll);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [hasCard, position.w, position.h]);
  const style: CSSProperties | undefined = wide || stagger !== undefined
    ? {
        ...(wide ? widgetPosition(position, zIndex) : {}),
        ...(stagger !== undefined ? { '--stagger': stagger } as CSSProperties : {}),
      }
    : undefined;

  return (
    <section
      className="home-widget"
      data-glide-id={widget.id}
      data-widget-id={widget.id}
      style={style}
      data-enter={stagger !== undefined || undefined}
      data-card={hasCard ? undefined : 'false'}
      data-title={hasTitle ? undefined : 'false'}
      data-customizing={customizing || undefined}
      data-selected={selected || undefined}
      data-movable={canDrag ? 'true' : undefined}
      data-short={wide && hasCard && position.h <= homeRowScale}
      data-narrow={wide && hasCard && position.w <= homeColumnScale}
      aria-labelledby={headingId}
      onPointerDown={event => {
        if (customizing) onSelect?.();
        if (canDrag && onMove) onMove(event);
      }}
      onFocus={() => {
        if (customizing) onSelect?.();
      }}
    >
      <div className="home-widget-box">
        {hasTitle ? (
          <header className="home-widget-header" data-movable={canDrag}>
            <h2 id={headingId} className="home-widget-title">{widget.title}</h2>
          </header>
        ) : (
          <h2 id={headingId} className="home-sr-only">{widget.title}</h2>
        )}
        <div
          ref={scrollRef}
          className="home-widget-scroll"
          inert={customizing || undefined}
          tabIndex={focusable ? 0 : undefined}
          role={focusable ? 'group' : undefined}
          aria-labelledby={focusable ? headingId : undefined}
        >
          <div className="home-widget-body">{widget.content}</div>
        </div>
        {resize && (
          <div className="home-widget-footer" onPointerDown={event => event.stopPropagation()}>
            {resize}
          </div>
        )}
        {customizing && wide && onResizeEdge && resizeEdges.map(edge => (
          <div
            key={edge}
            className="home-resize-edge"
            data-resize={edge}
            aria-hidden="true"
            onPointerDown={event => {
              event.stopPropagation();
              onResizeEdge(event, edge);
            }}
          />
        ))}
      </div>
      {toolbar && (
        <div
          className="home-widget-toolbar"
          data-compact={wide && (position.w <= 24 || position.h <= 10) ? 'true' : undefined}
          data-below={wide && position.y < 10 ? 'true' : undefined}
          data-align-start={wide && position.x < 24 ? 'true' : undefined}
          onPointerDown={event => event.stopPropagation()}
        >
          {toolbar}
        </div>
      )}
    </section>
  );
}
