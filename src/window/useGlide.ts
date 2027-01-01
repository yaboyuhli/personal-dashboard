import { useLayoutEffect, useRef, type RefObject } from 'react';

export function motionOff(): boolean {
  return document.documentElement.dataset.motion === 'off'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function openDialogFromTrigger(dialog: HTMLDialogElement | null, opener?: HTMLElement | null) {
  if (!dialog) return;
  const trigger = opener ?? (document.activeElement instanceof HTMLButtonElement ? document.activeElement : null);
  dialog.showModal();
  if (!trigger) {
    dialog.style.removeProperty('--dialog-ox');
    dialog.style.removeProperty('--dialog-oy');
    return;
  }
  const triggerRect = trigger.getBoundingClientRect();
  if (triggerRect.width === 0 && triggerRect.height === 0) return;
  const ox = triggerRect.left + triggerRect.width / 2 - dialog.offsetLeft; // Offsets ignore the opening scale.
  const oy = triggerRect.top + triggerRect.height / 2 - dialog.offsetTop;
  dialog.style.setProperty('--dialog-ox', `${ox}px`);
  dialog.style.setProperty('--dialog-oy', `${oy}px`);
}

function glideChildren(root: HTMLElement): HTMLElement[] {
  return Array.from(root.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && 'glideId' in el.dataset,
  );
}

export function useGlide(
  container: RefObject<HTMLElement | null>,
  deps: readonly unknown[],
  options?: { skipId?: string | null; enabled?: boolean },
) {
  const rects = useRef(new Map<string, { left: number; top: number }>());
  const anims = useRef(new Map<string, Animation>());
  const skipId = options?.skipId ?? null;
  const enabled = options?.enabled ?? true;

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) {
      rects.current.clear();
      return;
    }

    const items = glideChildren(root);
    const nextRects = new Map<string, { left: number; top: number }>();
    const off = !enabled || motionOff();
    const style = off ? null : getComputedStyle(document.documentElement);
    const duration = style ? parseFloat(style.getPropertyValue('--motion-normal')) : 0;
    const easing = style?.getPropertyValue('--motion-ease').trim() || 'cubic-bezier(0.2, 0.8, 0.2, 1)';

    for (const el of items) {
      const id = el.dataset.glideId!;
      const active = anims.current.get(id);
      let tx = 0;
      let ty = 0;
      if (active) {
        if (active.playState === 'running') {
          const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform);
          tx = matrix.m41;
          ty = matrix.m42;
        }
        active.cancel();
        anims.current.delete(id);
      }

      const next = { left: el.offsetLeft, top: el.offsetTop };
      nextRects.set(id, next);

      if (off || duration <= 0 || id === skipId) continue;
      const prev = rects.current.get(id);
      if (!prev) continue;

      const dx = prev.left + tx - next.left;
      const dy = prev.top + ty - next.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        const anim = el.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: 'translate(0, 0)' },
          ],
          { duration, easing },
        );
        anims.current.set(id, anim);
        const clear = () => {
          if (anims.current.get(id) === anim) anims.current.delete(id);
        };
        anim.onfinish = clear;
        anim.oncancel = clear;
      }
    }

    rects.current = nextRects;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, skipId, enabled]);

  // Keep positions fresh after layout changes that did not trigger a glide.
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const nextRects = new Map<string, { left: number; top: number }>();
    for (const el of glideChildren(root)) {
      nextRects.set(el.dataset.glideId!, { left: el.offsetLeft, top: el.offsetTop });
    }
    rects.current = nextRects;
  });
}
