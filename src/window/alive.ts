import { useEffect, useRef, useState, type RefObject } from 'react';

export type MotionMode = 'calm' | 'lively' | 'off';

export function motionMode(): MotionMode {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 'off';
  if (document.documentElement.dataset.motion === 'off') return 'off';
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return 'off';
  }
  return document.documentElement.dataset.motion === 'lively' ? 'lively' : 'calm';
}

function finePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/**
 * Pure number animation stepper so it can be tested without a DOM.
 * Counts from `from` to `to` over `duration` ms using ease-out cubic,
 * and always lands on the exact `to` value at or after `duration`.
 */
export function interpolateNumber(from: number, to: number, elapsedMs: number, durationMs: number): { value: number; done: boolean } {
  if (durationMs <= 0 || elapsedMs >= durationMs || from === to) {
    return { value: to, done: true };
  }
  const t = Math.max(0, Math.min(1, elapsedMs / durationMs));
  const eased = 1 - (1 - t) ** 3;
  return { value: from + (to - from) * eased, done: false };
}

export interface NumberAnimator {
  setTarget(next: number, now: number): number;
  step(now: number): { value: number; done: boolean };
  isRunning(): boolean;
  cancel(): void;
}

export function createNumberAnimator(initial: number, durationMs = 400): NumberAnimator {
  let current = initial;
  let from = initial;
  let target = initial;
  let startTime = 0;
  let running = false;

  return {
    setTarget(next: number, now: number) {
      if (next === target && !running) return current;
      if (durationMs <= 0) {
        current = next;
        from = next;
        target = next;
        running = false;
        return current;
      }
      if (running) {
        const res = interpolateNumber(from, target, now - startTime, durationMs);
        current = res.value;
      }
      from = current;
      target = next;
      startTime = now;
      running = from !== target;
      return current;
    },
    step(now: number) {
      if (!running) return { value: target, done: true };
      const res = interpolateNumber(from, target, now - startTime, durationMs);
      current = res.value;
      if (res.done) {
        current = target;
        from = target;
        running = false;
      }
      return { value: current, done: !running };
    },
    isRunning() {
      return running;
    },
    cancel() {
      running = false;
      current = target;
      from = target;
    },
  };
}

/**
 * Counts a number to its new value in ~400ms after a change, never on first showing.
 * Skips animation when motion is off or reduced. No frame loop while idle.
 */
export function useAnimatedNumber(value: number | null, durationMs = 400): number | null {
  const [display, setDisplay] = useState<number | null>(value);
  const animatorRef = useRef<NumberAnimator | null>(null);
  const rafRef = useRef<number>(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      if (value !== null) {
        animatorRef.current = createNumberAnimator(value, durationMs);
      }
      setDisplay(value);
      return;
    }

    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }

    if (value === null || !Number.isFinite(value) || motionMode() === 'off') {
      animatorRef.current?.cancel();
      animatorRef.current = value !== null && Number.isFinite(value) ? createNumberAnimator(value, durationMs) : null;
      setDisplay(value);
      return;
    }

    const now = performance.now();
    if (!animatorRef.current) {
      animatorRef.current = createNumberAnimator(value, durationMs);
      setDisplay(value);
      return;
    }

    const animator = animatorRef.current;
    animator.setTarget(value, now);
    if (!animator.isRunning()) {
      setDisplay(value);
      return;
    }

    const jumpToFinal = () => {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      animator.cancel();
      setDisplay(value);
    };

    const mql = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    const onMotionChange = () => {
      if (motionMode() === 'off') jumpToFinal();
    };
    mql?.addEventListener('change', onMotionChange);
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(onMotionChange)
      : null;
    observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });

    const tick = (frameNow: number) => {
      rafRef.current = 0;
      if (motionMode() === 'off') {
        jumpToFinal();
        return;
      }
      const res = animator.step(frameNow);
      setDisplay(res.value);
      if (!res.done) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        mql?.removeEventListener('change', onMotionChange);
        observer?.disconnect();
      }
    };
    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      mql?.removeEventListener('change', onMotionChange);
      observer?.disconnect();
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [value, durationMs]);

  return display;
}

/**
 * Single pointer listener for a grid or list of cards.
 * Writes --card-px and --card-py at most once per animation frame and only while over a card.
 * Reads getBoundingClientRect() at most once per entered card.
 */
export function usePointerGrid(
  containerRef: RefObject<HTMLElement | null>,
  cardSelector: string,
  options?: { disabled?: boolean },
) {
  const disabled = options?.disabled ?? false;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || disabled) return;

    let raf = 0;
    let pendingX = 0;
    let pendingY = 0;
    let pendingTarget: Element | null = null;
    let activeCard: HTMLElement | null = null;
    let activeRect: DOMRect | null = null;

    function isActive() {
      return motionMode() !== 'off' && finePointer();
    }

    function clearCard() {
      if (!activeCard) return;
      delete activeCard.dataset.pointer;
      activeCard.style.removeProperty('--card-px');
      activeCard.style.removeProperty('--card-py');
      activeCard = null;
      activeRect = null;
    }

    function flush() {
      raf = 0;
      const rawTarget = pendingTarget;
      pendingTarget = null;
      if (!rawTarget || !isActive()) {
        clearCard();
        return;
      }
      const card = rawTarget.closest<HTMLElement>(cardSelector);
      if (!card || !container!.contains(card)) {
        clearCard();
        return;
      }
      if (card !== activeCard) {
        clearCard();
        activeCard = card;
        activeRect = card.getBoundingClientRect();
      } else if (!activeRect) {
        activeRect = card.getBoundingClientRect();
      }
      const x = Math.round(pendingX - activeRect.left);
      const y = Math.round(pendingY - activeRect.top);
      card.dataset.pointer = 'true';
      card.style.setProperty('--card-px', `${x}px`);
      card.style.setProperty('--card-py', `${y}px`);
    }

    function onMove(event: globalThis.PointerEvent) {
      if (event.pointerType === 'touch' || !isActive()) {
        clearCard();
        return;
      }
      pendingX = event.clientX;
      pendingY = event.clientY;
      pendingTarget = event.target instanceof Element ? event.target : null;
      if (!raf) raf = window.requestAnimationFrame(flush);
    }

    function onLeave() {
      pendingTarget = null;
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      clearCard();
    }

    function invalidateRect() {
      activeRect = null;
    }

    const observer = new MutationObserver(() => {
      if (!isActive()) onLeave();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });

    container.addEventListener('pointermove', onMove, { passive: true });
    container.addEventListener('pointerleave', onLeave, { passive: true });
    window.addEventListener('scroll', invalidateRect, { passive: true, capture: true });
    window.addEventListener('resize', invalidateRect, { passive: true });
    window.addEventListener('blur', onLeave);

    return () => {
      observer.disconnect();
      onLeave();
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', invalidateRect, { capture: true });
      window.removeEventListener('resize', invalidateRect);
      window.removeEventListener('blur', onLeave);
    };
  }, [containerRef, cardSelector, disabled]);
}

/**
 * Pure helper for quick task tick/untick state transitions (used by tests and tasks UI).
 */
export interface TaskTickController {
  begin(id: string): number;
  settle(id: string, seq: number, ok: boolean, done: boolean, openInData: boolean): boolean;
  tick(id: string): void;
  untick(id: string): void;
  clear(id: string): void;
  isSparking(id: string): boolean;
  isHeld(id: string): boolean;
  heldPhase(id: string): 'hold' | 'fade' | 'restoring' | undefined;
  activeTimers(): number;
  dispose(): void;
}

export function createTaskTickController(
  options: {
    sparkMs: number;
    holdMs: number;
    fadeMs: number;
    openOnly: boolean;
    motionOff: () => boolean;
    setTimeout: (fn: () => void, ms: number) => number;
    clearTimeout: (id: number) => void;
    onChange?: () => void;
  },
): TaskTickController {
  const sparking = new Set<string>();
  const held = new Map<string, 'hold' | 'fade' | 'restoring'>();
  const sparkTimers = new Map<string, number>();
  const leaveTimers = new Map<string, number[]>();
  const seqById = new Map<string, number>();

  function clearLeave(id: string) {
    const list = leaveTimers.get(id);
    if (list) {
      for (const t of list) options.clearTimeout(t);
      leaveTimers.delete(id);
    }
  }

  function clearSpark(id: string) {
    const t = sparkTimers.get(id);
    if (t !== undefined) {
      options.clearTimeout(t);
      sparkTimers.delete(id);
    }
    sparking.delete(id);
  }

  return {
    begin(id: string) {
      const next = (seqById.get(id) ?? 0) + 1;
      seqById.set(id, next);
      return next;
    },
    settle(id: string, seq: number, ok: boolean, done: boolean, openInData: boolean) {
      if (seqById.get(id) !== seq) return false;
      if (!ok || (!done && openInData)) {
        clearSpark(id);
        clearLeave(id);
        if (held.delete(id)) {
          options.onChange?.();
        }
      }
      return true;
    },
    tick(id: string) {
      if (options.motionOff()) {
        clearSpark(id);
        clearLeave(id);
        held.delete(id);
        options.onChange?.();
        return;
      }
      clearSpark(id);
      sparking.add(id);
      const st = options.setTimeout(() => {
        sparkTimers.delete(id);
        sparking.delete(id);
        options.onChange?.();
      }, options.sparkMs);
      sparkTimers.set(id, st);

      if (options.openOnly) {
        clearLeave(id);
        held.set(id, 'hold');
        const t1 = options.setTimeout(() => {
          if (held.get(id) === 'hold') {
            held.set(id, 'fade');
            options.onChange?.();
          }
        }, options.holdMs);
        const t2 = options.setTimeout(() => {
          leaveTimers.delete(id);
          held.delete(id);
          options.onChange?.();
        }, options.holdMs + options.fadeMs);
        leaveTimers.set(id, [t1, t2]);
      }
      options.onChange?.();
    },
    untick(id: string) {
      clearSpark(id);
      clearLeave(id);
      if (held.has(id)) {
        held.set(id, 'restoring');
      }
      options.onChange?.();
    },
    clear(id: string) {
      clearSpark(id);
      clearLeave(id);
      if (held.delete(id)) {
        options.onChange?.();
      }
    },
    isSparking(id: string) {
      return sparking.has(id);
    },
    isHeld(id: string) {
      const phase = held.get(id);
      return phase === 'hold' || phase === 'fade';
    },
    heldPhase(id: string) {
      return held.get(id);
    },
    activeTimers() {
      let count = sparkTimers.size;
      for (const list of leaveTimers.values()) count += list.length;
      return count;
    },
    dispose() {
      for (const t of sparkTimers.values()) options.clearTimeout(t);
      sparkTimers.clear();
      sparking.clear();
      for (const list of leaveTimers.values()) {
        for (const t of list) options.clearTimeout(t);
      }
      leaveTimers.clear();
      held.clear();
    },
  };
}
