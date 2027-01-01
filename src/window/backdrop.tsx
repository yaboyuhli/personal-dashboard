import { useEffect, useRef } from 'react';
import type { Backdrop, BackdropLayer, BackdropShape } from '../shared/backdrop.ts';
import type { ProfilePreferences } from '../shared/profile-preferences.ts';

type Motion = ProfilePreferences['motion'];
import type { Mode } from '../shared/themes.ts';

const MAX_FPS = 30;
const FRAME_MS = 1000 / MAX_FPS;
const MAX_DPR = 1.5;
const GLOW_SCALE = 0.25;
const COLOR_STEPS = 8;
const SPRITE_SIZE = 64;
const BUDGET_LIMIT_MS = 12;
const BUDGET_WINDOW = 16;

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHex(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function sampleColor(colors: readonly string[], t: number): string {
  if (colors.length === 1) return colors[0];
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(scaled));
  const frac = scaled - index;
  const a = parseHex(colors[index]);
  const b = parseHex(colors[index + 1]);
  const r = Math.round(a[0] + (b[0] - a[0]) * frac);
  const g = Math.round(a[1] + (b[1] - a[1]) * frac);
  const bl = Math.round(a[2] + (b[2] - a[2]) * frac);
  return `rgb(${r} ${g} ${bl})`;
}

function createSprite(shape: BackdropShape, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const half = SPRITE_SIZE / 2;

  if (shape === 'glow') {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, color);
    grad.addColorStop(0.45, color);
    grad.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  } else if (shape === 'dot') {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half * 0.85);
    grad.addColorStop(0, color);
    grad.addColorStop(0.7, color);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.85, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === 'streak') {
    const grad = ctx.createLinearGradient(half, 2, half, SPRITE_SIZE - 2);
    grad.addColorStop(0, 'transparent');
    grad.addColorStop(0.35, color);
    grad.addColorStop(0.85, color);
    grad.addColorStop(1, 'transparent');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(half, 3);
    ctx.lineTo(half, SPRITE_SIZE - 3);
    ctx.stroke();
  } else if (shape === 'flake') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.translate(half, half);
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -half * 0.78);
      ctx.moveTo(0, -half * 0.48);
      ctx.lineTo(half * 0.2, -half * 0.65);
      ctx.moveTo(0, -half * 0.48);
      ctx.lineTo(-half * 0.2, -half * 0.65);
      ctx.stroke();
    }
  } else if (shape === 'petal') {
    ctx.fillStyle = color;
    ctx.translate(half, half);
    ctx.beginPath();
    ctx.moveTo(0, -half * 0.8);
    ctx.bezierCurveTo(half * 0.65, -half * 0.35, half * 0.55, half * 0.55, 0, half * 0.8);
    ctx.bezierCurveTo(-half * 0.55, half * 0.55, -half * 0.65, -half * 0.35, 0, -half * 0.8);
    ctx.fill();
  } else if (shape === 'bubble') {
    const r = half * 0.82;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(half - r * 0.32, half - r * 0.32, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === 'star') {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half * 0.9);
    grad.addColorStop(0, color);
    grad.addColorStop(0.3, color);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.translate(half, half);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const radius = i % 2 === 0 ? half * 0.88 : half * 0.22;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  } else if (shape === 'ember') {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half * 0.9);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.32, color);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

type Piece = {
  x: number;
  y: number;
  age: number;
  life: number;
  size: number;
  speed: number;
  phase: number;
  swayFreq: number;
  spinRate: number;
  angle: number;
};

type LayerState = {
  layer: BackdropLayer;
  sprites: HTMLCanvasElement[];
  vx: number;
  vy: number;
  px: number;
  py: number;
  baseAngle: number;
  pieces: Piece[];
  rng: () => number;
};

function spawnPiece(
  layer: BackdropLayer,
  width: number,
  height: number,
  rng: () => number,
  initial: boolean,
): Piece {
  const life = layer.life[0] + rng() * (layer.life[1] - layer.life[0]);
  const size = layer.size[0] + rng() * (layer.size[1] - layer.size[0]);
  const speed = layer.speed * (0.75 + rng() * 0.5);
  let x = rng() * width;
  let y = rng() * height;
  if (!initial) {
    if (layer.from === 'bottom') {
      y = height + size * 0.35;
    } else if (layer.from === 'top') {
      y = -size * 0.35;
    }
  } else if (layer.from === 'bottom') {
    y = height + size * 0.35;
  } else if (layer.from === 'top') {
    y = -size * 0.35;
  }
  return {
    x,
    y,
    age: initial ? rng() * life : 0,
    life,
    size,
    speed,
    phase: rng() * Math.PI * 2,
    swayFreq: 0.7 + rng() * 1.1,
    spinRate: (rng() < 0.5 ? -1 : 1) * (layer.spin / 100) * (1.2 + rng() * 2.2),
    angle: rng() * Math.PI * 2,
  };
}

function createLayers(backdrop: Backdrop, width: number, height: number): LayerState[] {
  return backdrop.layers.map((layer, index) => {
    const rng = mulberry32(0x9e3779b9 ^ (index + 1) * 2654435761);
    const rad = (layer.direction * Math.PI) / 180;
    const vx = Math.sin(rad);
    const vy = -Math.cos(rad);
    const sprites = Array.from({ length: COLOR_STEPS }, (_, step) =>
      createSprite(layer.shape, sampleColor(layer.colors, step / (COLOR_STEPS - 1))),
    );
    const pieces = Array.from({ length: layer.amount }, () =>
      spawnPiece(layer, width, height, rng, true),
    );
    return {
      layer,
      sprites,
      vx,
      vy,
      px: -vy,
      py: vx,
      baseAngle: rad,
      pieces,
      rng,
    };
  });
}

function fadeAlpha(fade: BackdropLayer['fade'], progress: number, phase: number): number {
  if (fade === 'out') {
    return progress < 0.12 ? progress / 0.12 : Math.max(0, 1 - (progress - 0.12) / 0.88);
  }
  if (fade === 'twinkle') {
    const envelope = Math.sin(progress * Math.PI);
    const pulse = 0.45 + 0.55 * Math.sin(progress * Math.PI * 4 + phase);
    return Math.max(0, envelope * pulse);
  }
  return Math.sin(progress * Math.PI);
}

function stepLayers(
  states: readonly LayerState[],
  dt: number,
  speedFactor: number,
  width: number,
  height: number,
  budget: number,
) {
  const effectiveDt = dt * speedFactor;
  for (const state of states) {
    const { layer, vx, vy, px, py, pieces, rng } = state;
    const count = Math.max(1, Math.round(pieces.length * budget));
    const swayAmp = (layer.sway / 100) * 55;
    for (let i = 0; i < count; i++) {
      const piece = pieces[i];
      piece.age += effectiveDt;
      if (piece.age >= piece.life) {
        pieces[i] = spawnPiece(layer, width, height, rng, false);
        continue;
      }
      const swayVel = swayAmp * Math.cos(piece.age * piece.swayFreq + piece.phase);
      piece.x += (vx * piece.speed + px * swayVel) * effectiveDt;
      piece.y += (vy * piece.speed + py * swayVel) * effectiveDt;
      piece.angle += piece.spinRate * effectiveDt;
      const margin = piece.size + 40;
      if (piece.x < -margin) piece.x += width + margin * 2;
      else if (piece.x > width + margin) piece.x -= width + margin * 2;
    }
  }
}

function drawLayers(
  ctx: CanvasRenderingContext2D,
  glowCanvas: HTMLCanvasElement,
  glowCtx: CanvasRenderingContext2D,
  states: readonly LayerState[],
  width: number,
  height: number,
  dpr: number,
  budget: number,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const glowW = glowCanvas.width;
  const glowH = glowCanvas.height;
  let hasGlow = false;
  for (const state of states) {
    if (state.layer.shape === 'glow') {
      hasGlow = true;
      break;
    }
  }
  if (hasGlow) {
    glowCtx.setTransform(1, 0, 0, 1, 0, 0);
    glowCtx.clearRect(0, 0, glowW, glowH);
  }

  for (const state of states) {
    const { layer, sprites, baseAngle, pieces } = state;
    const isGlow = layer.shape === 'glow';
    const target = isGlow ? glowCtx : ctx;
    const scaleX = isGlow ? glowW / width : 1;
    const scaleY = isGlow ? glowH / height : 1;
    const count = Math.max(1, Math.round(pieces.length * budget));
    target.globalCompositeOperation = layer.blend === 'light' ? 'lighter' : 'source-over';

    for (let i = 0; i < count; i++) {
      const piece = pieces[i];
      const progress = Math.max(0, Math.min(1, piece.age / piece.life));
      const alpha = fadeAlpha(layer.fade, progress, piece.phase);
      if (alpha <= 0.01) continue;
      const size = Math.max(1, piece.size * (1 + (layer.grow / 100) * progress));
      const spriteIndex = Math.min(COLOR_STEPS - 1, Math.floor(progress * COLOR_STEPS));
      const sprite = sprites[spriteIndex];
      target.globalAlpha = alpha;

      if (isGlow) {
        const drawW = size * scaleX;
        const drawH = size * scaleY;
        target.drawImage(sprite, piece.x * scaleX - drawW / 2, piece.y * scaleY - drawH / 2, drawW, drawH);
      } else if (layer.shape === 'streak' || layer.spin > 0 || layer.shape === 'petal') {
        target.save();
        target.translate(piece.x, piece.y);
        target.rotate(layer.shape === 'streak' ? baseAngle : piece.angle);
        target.drawImage(sprite, -size / 2, -size / 2, size, size);
        target.restore();
      } else {
        target.drawImage(sprite, piece.x - size / 2, piece.y - size / 2, size, size);
      }
    }
  }

  if (hasGlow) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(glowCanvas, 0, 0, width, height);
  }
}

export function BackdropCanvas({ backdrop, motion, mode }: {
  backdrop?: Backdrop;
  motion: Motion;
  mode: Mode;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !backdrop || backdrop.strength <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const glowCanvas = document.createElement('canvas');
    const glowCtx = glowCanvas.getContext('2d');
    if (!glowCtx) return;

    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = Math.max(1, window.innerWidth);
    let height = Math.max(1, window.innerHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    let budget = 1;
    let halvings = 0;
    let frameTimes: number[] = [];
    let rafId = 0;
    let lastTime = 0;
    let lastDraw = 0;

    function resizeCanvas() {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      glowCanvas.width = Math.max(1, Math.round(width * GLOW_SCALE));
      glowCanvas.height = Math.max(1, Math.round(height * GLOW_SCALE));
    }

    resizeCanvas();
    let states = createLayers(backdrop, width, height);

    // Pre-advance so the first frame (and static still frames) are well-populated.
    for (let i = 0; i < 60; i++) {
      stepLayers(states, 0.15, 1, width, height, budget);
    }

    function isStatic(): boolean {
      return motion === 'off' || reducedQuery.matches;
    }

    function speedFactor(): number {
      return motion === 'lively' ? 1 : 0.6;
    }

    function renderOnce() {
      drawLayers(ctx!, glowCanvas, glowCtx!, states, width, height, dpr, budget);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
      lastDraw = 0;
    }

    function tick(now: number) {
      rafId = 0;
      if (document.hidden || isStatic()) return;
      if (lastDraw && now - lastDraw < FRAME_MS) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
      lastTime = now;
      lastDraw = now;

      const start = performance.now();
      if (dt > 0) stepLayers(states, dt, speedFactor(), width, height, budget);
      drawLayers(ctx!, glowCanvas, glowCtx!, states, width, height, dpr, budget);
      const elapsed = performance.now() - start;

      if (halvings < 2) {
        frameTimes.push(elapsed);
        if (frameTimes.length >= BUDGET_WINDOW) {
          const avg = frameTimes.reduce((sum, v) => sum + v, 0) / frameTimes.length;
          frameTimes = [];
          if (avg > BUDGET_LIMIT_MS) {
            halvings++;
            budget *= 0.5;
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    }

    function syncRunning() {
      stopLoop();
      renderOnce();
      if (!document.hidden && !isStatic()) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    function onResize() {
      resizeCanvas();
      states = createLayers(backdrop!, width, height);
      for (let i = 0; i < 60; i++) {
        stepLayers(states, 0.15, 1, width, height, budget);
      }
      renderOnce();
    }

    syncRunning();
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', syncRunning);
    reducedQuery.addEventListener('change', syncRunning);

    return () => {
      stopLoop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', syncRunning);
      reducedQuery.removeEventListener('change', syncRunning);
    };
  }, [backdrop, motion, mode]);

  if (!backdrop || backdrop.strength <= 0) return null;
  return <canvas ref={ref} aria-hidden="true" className="workspace-backdrop" />;
}
