import { useEffect, useRef } from 'react';
import { backdropFields, type Backdrop, type BackdropLayer, type BackdropReact, type BackdropShape } from '../shared/backdrop.ts';
import type { Motion } from '../shared/profile-preferences.ts';
import type { Mode } from '../shared/themes.ts';

const MAX_FPS = 30;
const FRAME_MS = 1000 / MAX_FPS;
const MAX_DPR = 1.5;
const GLOW_SCALE = 0.25;
const COLOR_STEPS = 8;
const SPRITE_SIZE = 64;
const CODE_CHARACTERS = '0123456789アイウエオカキクケコサシスセソタツテナニヌネハヒホマミムメモヤヨラリワ+*=<>';
const BUDGET_LIMIT_MS = 12;
const BUDGET_WINDOW = 16;
const POINTER_RADIUS = 160;
const LINK_DIST = 135;
const MAX_LINKS_PER_POINT = 4;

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

function sampleRgb(colors: readonly string[], t: number): [number, number, number] {
  if (colors.length === 1) return parseHex(colors[0]);
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(scaled));
  const frac = scaled - index;
  const a = parseHex(colors[index]);
  const b = parseHex(colors[index + 1]);
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

function sampleColor(colors: readonly string[], t: number): string {
  const [r, g, b] = sampleRgb(colors, t);
  return `rgb(${r} ${g} ${b})`;
}

type FieldShape = typeof backdropFields[number];
const isField = (shape: BackdropShape): shape is FieldShape => backdropFields.some(field => field === shape);

function createSprite(shape: Exclude<BackdropShape, FieldShape>, color: string, mode: Mode): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const half = SPRITE_SIZE / 2;

  if (shape === 'code') {
    const side = SPRITE_SIZE * 3; // characters need more detail
    canvas.width = canvas.height = side;
    const rng = mulberry32(Number(color.replace(/\D/g, '').slice(0, 9)));
    const rows = 8;
    ctx.font = `600 ${side / rows * 0.95}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    for (let row = 0; row < rows; row++) {
      ctx.globalAlpha = ((row + 1) / rows) ** 1.4; // the lowest leads
      ctx.fillText(CODE_CHARACTERS[Math.floor(rng() * CODE_CHARACTERS.length)], side / 2, (row + 0.5) * side / rows);
    }
    return canvas;
  }

  if (shape === 'glow') {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    // Falls off like real light, without a visible disc.
    grad.addColorStop(0, '#000000');
    for (const at of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
      grad.addColorStop(at, `rgba(0, 0, 0, ${Math.exp(-4.5 * at * at) * (1 - at ** 4)})`);
    }
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  } else if (shape === 'dot' || shape === 'link') {
    const halo = ctx.createRadialGradient(half, half, 0, half, half, half * 0.95);
    halo.addColorStop(0, color);
    halo.addColorStop(0.32, color);
    halo.addColorStop(0.62, mode === 'light' ? 'rgba(130, 175, 235, 0.35)' : 'rgba(255, 255, 255, 0.25)');
    halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.95, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === 'streak') {
    const grad = ctx.createLinearGradient(half, 2, half, SPRITE_SIZE - 2);
    grad.addColorStop(0, 'transparent');
    grad.addColorStop(0.3, color);
    grad.addColorStop(0.85, color);
    grad.addColorStop(1, 'transparent');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(half, 3);
    ctx.lineTo(half, SPRITE_SIZE - 3);
    ctx.stroke();
  } else if (shape === 'flake') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.6;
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
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.82;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(half - r * 0.32, half - r * 0.32, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === 'star') {
    const glow = ctx.createRadialGradient(half, half, 0, half, half, half * 0.65);
    glow.addColorStop(0, color);
    glow.addColorStop(0.35, mode === 'light' ? 'rgba(130, 175, 235, 0.4)' : 'rgba(255, 255, 255, 0.35)');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.translate(half, half);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const radius = i % 2 === 0 ? half * 0.92 : half * 0.14;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  } else if (shape === 'ember') {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half * 0.9);
    if (mode === 'light') {
      grad.addColorStop(0, '#7a1604');
      grad.addColorStop(0.45, color);
      grad.addColorStop(1, 'transparent');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, color);
      grad.addColorStop(1, 'transparent');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

type FlameField = {
  kind: 'flame';
  layer: BackdropLayer;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  image: ImageData;
  lut: Uint8ClampedArray;
  light?: Float32Array; // kept between pictures, like the colours
  colors?: [number, number, number][];
  perm: Uint8Array;
  vals: Float32Array;
  cols: number;
  rows: number;
  time: number;
};

type Piece = {
  x: number;
  y: number;
  ox: number;
  oy: number;
  age: number;
  life: number;
  size: number;
  speed: number;
  phase: number;
  swayFreq: number;
  spinRate: number;
  angle: number;
};

type PointerState = {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  active: boolean;
  alpha: number;
};

type ParticleLayer = {
  kind: 'particles';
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

type LayerState = FlameField | ParticleLayer;

// From cool, transparent tips (the last colour) to the hot core (the first one).
function buildFlameLut(colors: readonly string[], mode: Mode): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let index = 0; index < 256; index++) {
    const heat = index / 255;
    const [r, g, b] = sampleRgb(colors, 1 - ease(0.02, 1.02, heat));
    lut.set([r, g, b, 255 * ease(0, mode === 'dark' ? 0.16 : 0.5, heat)], index * 4);
  }
  return lut;
}

function flameDimensions(width: number, height: number, scale: number) {
  const aspect = width / Math.max(1, height);
  const baseCols = Math.max(96, Math.min(240, Math.round(Math.sqrt(32400 * aspect))));
  const baseRows = Math.max(54, Math.min(160, Math.round(baseCols / aspect)));
  return {
    cols: Math.max(32, Math.round(baseCols * scale)),
    rows: Math.max(24, Math.round(baseRows * scale)),
  };
}

function resizeFlameField(field: FlameField, width: number, height: number, scale: number) {
  const { cols, rows } = flameDimensions(width, height, scale);
  if (field.cols === cols && field.rows === rows) return;
  field.cols = cols;
  field.rows = rows;
  field.canvas.width = cols;
  field.canvas.height = rows;
  field.image = field.ctx.createImageData(cols, rows);
}

function createFlameField(layer: BackdropLayer, width: number, height: number, seed: number, mode: Mode, scale = 1): FlameField {
  const { cols, rows } = flameDimensions(width, height, scale);
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(cols, rows);
  const rng = mulberry32(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    vals[i] = rng();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  return {
    kind: 'flame',
    layer,
    canvas,
    ctx,
    image,
    lut: buildFlameLut(layer.colors, mode),
    perm,
    vals,
    cols,
    rows,
    time: 0,
  };
}

function valueNoise(x: number, y: number, perm: Uint8Array, vals: Float32Array): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255;
  const x1 = (xi + 1) & 255;
  const y0 = yi & 255;
  const y1 = (yi + 1) & 255;
  const aa = vals[perm[perm[x0] + y0]];
  const ba = vals[perm[perm[x1] + y0]];
  const ab = vals[perm[perm[x0] + y1]];
  const bb = vals[perm[perm[x1] + y1]];
  const r0 = aa + (ba - aa) * u;
  const r1 = ab + (bb - ab) * u;
  return r0 + (r1 - r0) * v;
}

const ease = (from: number, to: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// Tongues of fire: every column has a tip height from ridged noise, so tips are pointed. The column
// a cell belongs to is bent by rising noise, and more so higher up, so the tongues lick and lean.
function renderFlameField(field: FlameField) {
  const { layer, cols, rows, image, lut, perm, vals, time } = field;
  const data = image.data;
  data.fill(0);
  const height = rows * Math.max(0.05, Math.min(1, layer.size[1] / 100));
  const sway = layer.sway / 100;
  const density = 0.55 + (layer.amount / 150) * 0.6;
  const rise = time * layer.speed / 70;
  const drift = time * (0.25 + sway * 0.5) * 0.3;
  const noise = (x: number, y: number) => valueNoise(x, y, perm, vals);

  for (let y = Math.max(0, Math.ceil(rows - 1 - height * 1.25)); y < rows; y++) {
    const h = (rows - 1 - y) / height;
    for (let x = 0; x < cols; x++) {
      const across = x / height;
      const bend = ((noise(across * 1.7, h * 1.5 - rise * 0.8) - 0.5) * 0.9
        + (noise(across * 4.3 + 9, h * 3.2 - rise * 1.5) - 0.5) * 0.35) * (0.15 + h) * (0.5 + sway * 0.8);
      const column = across + bend;
      const wide = noise(column * 3.1 + drift, time * 0.55);
      const fine = noise(column * 7.3 + 31, time * 1.1 - h * 0.6);
      const ridge = (1 - Math.abs(2 * wide - 1)) * 0.72 + (1 - Math.abs(2 * fine - 1)) * 0.28;
      const tip = 0.16 + 1.02 * Math.pow(ridge, 1.7) * density;
      if (h >= tip) continue;
      const streaks = noise(column * 8, h * 3 - rise * 1.9) * 0.6 + noise(column * 15, h * 6 - rise * 2.8) * 0.4;
      const heat = Math.min(1, (1 - h / tip) * (0.68 + 0.5 * streaks) - Math.max(0, 0.5 - streaks) * 0.8 * h);
      if (heat <= 0) continue;
      const source = Math.floor(heat * 255) * 4;
      const target = (y * cols + x) * 4;
      data[target] = lut[source];
      data[target + 1] = lut[source + 1];
      data[target + 2] = lut[source + 2];
      data[target + 3] = lut[source + 3];
    }
  }

  field.ctx.putImageData(image, 0, 0);
}

// Curtains of light: three folded lower edges from which rays rise. Colours run from the edge upwards.
function renderAuroraField(field: FlameField) {
  const { layer, cols, rows, image, perm, vals } = field;
  const data = image.data;
  if (field.light?.length !== data.length) field.light = new Float32Array(data.length);
  const light = field.light.fill(0);
  const colors = field.colors ??= Array.from({ length: 64 }, (_, step) => sampleRgb(layer.colors, step / 63));
  const time = field.time * layer.speed / 100;
  const sway = 0.4 + layer.sway / 100;
  const reach = rows * layer.size[1] / 100;
  const open = 0.62 - (layer.amount / 150) * 0.42;
  const noise = (x: number, y: number) => valueNoise(x, y, perm, vals);

  for (let curtain = 0; curtain < 3; curtain++) {
    const own = curtain * 37.3;
    for (let x = 0; x < cols; x++) {
      const across = x / rows;
      const presence = ease(open, open + 0.3, noise(across * 0.8 + own * 2 - time * 0.22 + 90, time * 0.13 + own));
      if (presence <= 0) continue;
      const fold = (noise(across * 0.9 + own + time * 0.25, time * 0.18 + own) - 0.5) * 0.5
        + (noise(across * 2.6 + own - time * 0.3 + 60, time * 0.3) - 0.5) * 0.16;
      const edge = (0.42 + curtain * 0.17 + fold * sway) * rows;
      const ray = across + (noise(across * 2.1 + own, time * 0.25) - 0.5) * 0.5 + 1;
      const rays = 0.35 + 0.85 * Math.pow(noise(ray * 13 + own + time * 0.6, time * 0.5), 1.3)
        * (0.55 + 0.9 * noise(ray * 34 + own, time * 0.9));
      const length = reach * (0.55 + 0.75 * noise(ray * 5 + own, time * 0.4));
      const soft = rows * 0.03;
      const strength = presence * rays * (1 - curtain * 0.18) * 1.15;
      for (let y = Math.max(0, Math.ceil(edge - length)); y < Math.min(rows, edge + soft); y++) {
        const up = (edge - y) / length;
        const value = strength * (up < 0 ? ease(-soft / length, 0, up) : Math.pow(Math.max(0, 1 - up), 1.5));
        const color = colors[Math.max(0, Math.min(63, Math.round(up * 72)))];
        const target = (y * cols + x) * 4;
        light[target] += color[0] * value;
        light[target + 1] += color[1] * value;
        light[target + 2] += color[2] * value;
        light[target + 3] += value;
      }
    }
  }

  for (let index = 0; index < light.length; index += 4) {
    const total = light[index + 3] || 1;
    data[index] = light[index] / total;
    data[index + 1] = light[index + 1] / total;
    data[index + 2] = light[index + 2] / total;
    data[index + 3] = Math.min(1, light[index + 3]) * 255;
  }
  field.ctx.putImageData(image, 0, 0);
}

// Waves behind each other, far to near: the far ones are higher, smaller and slower. Drawn as curves, so
// that the crests stay sharp.
function drawWaves(
  ctx: CanvasRenderingContext2D,
  { layer, time }: FlameField,
  width: number,
  height: number,
  pointer: PointerState,
  react: BackdropReact,
) {
  const count = Math.max(2, Math.min(8, layer.amount));
  const [low, high] = layer.size;
  const step = Math.max(8, width / 240); // a very wide window costs no more
  const swing = time * Math.min(1, layer.speed / 20);
  const pointerActive = (react === 'push' || react === 'pull') && pointer.alpha > 0.01;
  const pointerSign = react === 'push' ? 1 : -1;
  for (let wave = 0; wave < count; wave++) {
    const near = wave / (count - 1);
    const top = height * (1 - (high + (low - high) * near) / 100);
    const crest = (5 + layer.sway * 0.32) * (0.6 + near * 0.6);
    const long = (Math.PI * 2) / (300 + near * 320);
    const roll = time * layer.speed * (0.5 + near * 0.7) * (wave % 2 ? -1 : 1);
    const swell = Math.sin(swing * 0.35 + wave * 1.9) * crest * 0.3;
    const [r, g, b] = sampleRgb(layer.colors, near);
    const fill = ctx.createLinearGradient(0, top - crest, 0, height);
    fill.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.75)`);
    fill.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.4)`);
    ctx.beginPath();
    for (let x = 0; x < width + step; x += step) {
      const at = (x + roll) * long + wave * 2.1;
      let y = top + swell + (Math.sin(at) * 0.65 + Math.sin(at * 2.3 + swing * 0.4 + wave) * 0.25) * crest;
      if (pointerActive) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < POINTER_RADIUS) {
          y += (1 - dist / POINTER_RADIUS) * 16 * pointerSign * pointer.alpha;
        }
      }
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width + step, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
}

// Glowing perspective floor running toward the viewer up to a horizon.
function drawGrid(
  ctx: CanvasRenderingContext2D,
  { layer, time }: FlameField,
  width: number,
  height: number,
  mode: Mode,
  pointer: PointerState,
  react: BackdropReact,
) {
  const floorHeight = height * Math.max(0.05, Math.min(1, layer.size[1] / 100));
  const horizonY = height - floorHeight;
  const pointerActive = (react === 'push' || react === 'pull') && pointer.alpha > 0.01;
  const pointerShift = pointerActive
    ? ((pointer.x / Math.max(1, width)) - 0.5) * 72 * (react === 'push' ? -1 : 1) * pointer.alpha
    : 0;
  const swayOffset = Math.sin(time * 0.45) * (layer.sway / 100) * width * 0.07 + pointerShift;
  const vanishX = width * 0.5 + swayOffset;
  const baseAlpha = mode === 'dark' ? 0.5 : 0.16;

  // One soft glow along the horizon.
  const [hr, hg, hb] = sampleRgb(layer.colors, 0);
  const glowBand = Math.max(24, floorHeight * 0.16);
  const horizonGlow = ctx.createLinearGradient(0, horizonY - glowBand, 0, horizonY + glowBand);
  horizonGlow.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, 0)`);
  horizonGlow.addColorStop(0.5, `rgba(${hr}, ${hg}, ${hb}, ${mode === 'dark' ? 0.24 : 0.06})`);
  horizonGlow.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
  ctx.fillStyle = horizonGlow;
  ctx.fillRect(0, horizonY - glowBand, width, glowBand * 2);

  ctx.lineWidth = 1;

  // Receding lines from horizon to front.
  const cols = Math.max(6, Math.min(24, Math.round(6 + (layer.amount / 150) * 18)));
  const [fr, fg, fb] = sampleRgb(layer.colors, 1);
  const colGrad = ctx.createLinearGradient(0, horizonY, 0, height);
  colGrad.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, 0)`);
  colGrad.addColorStop(0.24, `rgba(${hr}, ${hg}, ${hb}, ${baseAlpha * 0.65})`);
  colGrad.addColorStop(1, `rgba(${fr}, ${fg}, ${fb}, ${baseAlpha})`);
  ctx.strokeStyle = colGrad;
  const spread = width * 1.9;
  const curveShift = swayOffset * 0.25;
  ctx.beginPath();
  for (let i = 0; i <= cols; i++) {
    const u = (i / cols - 0.5) * 2;
    const x0 = vanishX + u * width * 0.04;
    const x1 = width * 0.5 + u * spread * 0.5;
    ctx.moveTo(x0, horizonY);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 + curveShift, horizonY + floorHeight * 0.45, x1, height);
  }
  ctx.stroke();

  // Horizontal depth lines running toward the viewer.
  const rows = Math.max(6, Math.min(28, Math.round(6 + (layer.amount / 150) * 22)));
  const phase = ((time * layer.speed) / 140) % 1;
  for (let i = 0; i < rows; i++) {
    const t = (i + phase) / rows;
    const y = horizonY + t * t * floorHeight;
    let alpha = ease(0, 0.28, t) * baseAlpha;
    if (pointerActive) {
      const dy = Math.abs(pointer.y - y);
      if (dy < 120) alpha = Math.min(0.8, alpha + (1 - dy / 120) * 0.2 * pointer.alpha);
    }
    if (alpha <= 0.01) continue;
    const [r, g, b] = sampleRgb(layer.colors, t);
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function spawnPiece(
  layer: BackdropLayer,
  width: number,
  height: number,
  rng: () => number,
  initial: boolean,
): Piece {
  let life = layer.life[0] + rng() * (layer.life[1] - layer.life[0]);
  const size = layer.size[0] + rng() * (layer.size[1] - layer.size[0]);
  const speed = layer.speed * (0.75 + rng() * 0.5);
  const x = rng() * width;
  let y = rng() * height;
  if (layer.from === 'bottom') y = height + size * 0.35;
  else if (layer.from === 'top') y = -size * 0.35;
  const fall = -Math.cos((layer.direction * Math.PI) / 180) * speed;
  // What falls from the top crosses the whole window, however tall it is.
  if (layer.from === 'top' && fall > 1) life = Math.max(life, (height + size) / fall);
  const age = initial ? rng() * life : 0;
  if (layer.from !== 'everywhere') y += fall * age;
  return {
    x,
    y,
    ox: 0,
    oy: 0,
    age,
    life,
    size,
    speed,
    phase: rng() * Math.PI * 2,
    swayFreq: 0.7 + rng() * 1.1,
    spinRate: (rng() < 0.5 ? -1 : 1) * (layer.spin / 100) * (1.2 + rng() * 2.2),
    angle: rng() * Math.PI * 2,
  };
}

function createLayers(backdrop: Backdrop, width: number, height: number, mode: Mode): LayerState[] {
  return backdrop.layers.map((layer, index) => {
    const seed = 0x9e3779b9 ^ (index + 1) * 2654435761;
    if (isField(layer.shape)) {
      return createFlameField(layer, width, height, seed, mode);
    }
    const rng = mulberry32(seed);
    const rad = (layer.direction * Math.PI) / 180;
    const vx = Math.sin(rad);
    const vy = -Math.cos(rad);
    const sprites = Array.from({ length: COLOR_STEPS }, (_, step) =>
      createSprite(layer.shape as Exclude<BackdropShape, FieldShape>, sampleColor(layer.colors, step / (COLOR_STEPS - 1)), mode),
    );
    const pieces = Array.from({ length: layer.amount }, () =>
      spawnPiece(layer, width, height, rng, true),
    );
    return {
      kind: 'particles',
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

function resizeLayers(
  states: readonly LayerState[],
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  flameScale: number,
) {
  const sx = newWidth / Math.max(1, oldWidth);
  const sy = newHeight / Math.max(1, oldHeight);
  for (const state of states) {
    if (state.kind === 'flame') {
      resizeFlameField(state, newWidth, newHeight, flameScale);
    } else {
      for (const piece of state.pieces) {
        piece.x *= sx;
        piece.y *= sy;
      }
    }
  }
}

function fadeAlpha(fade: BackdropLayer['fade'], progress: number, phase: number): number {
  if (fade === 'out') {
    return progress < 0.12 ? progress / 0.12 : Math.max(0, 1 - (progress - 0.12) / 0.88);
  }
  if (fade === 'twinkle') {
    const envelope = Math.sin(progress * Math.PI);
    const pulse = 0.5 + 0.5 * Math.sin(progress * Math.PI * 4 + phase);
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
  pointer?: PointerState,
  react: BackdropReact = 'none',
) {
  const effectiveDt = dt * speedFactor;
  const movePointer = (react === 'push' || react === 'pull') && !!pointer && pointer.alpha > 0.01;
  const sign = react === 'push' ? 1 : -1;
  const lerp = Math.min(1, dt * 6);
  const decay = Math.exp(-dt * 4);

  for (const state of states) {
    if (state.kind === 'flame') {
      state.time += effectiveDt;
      continue;
    }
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

      if (movePointer && pointer) {
        const dx = piece.x + piece.ox - pointer.x;
        const dy = piece.y + piece.oy - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1 && dist < POINTER_RADIUS) {
          const force = (1 - dist / POINTER_RADIUS) * 40 * pointer.alpha;
          const tx = (dx / dist) * force * sign;
          const ty = (dy / dist) * force * sign;
          piece.ox += (tx - piece.ox) * lerp;
          piece.oy += (ty - piece.oy) * lerp;
          continue;
        }
      }
      if (Math.abs(piece.ox) > 0.05 || Math.abs(piece.oy) > 0.05) {
        piece.ox *= decay;
        piece.oy *= decay;
      } else {
        piece.ox = 0;
        piece.oy = 0;
      }
    }
  }
}

function drawLinkLines(
  ctx: CanvasRenderingContext2D,
  state: ParticleLayer,
  count: number,
  mode: Mode,
  pointer: PointerState,
  react: BackdropReact,
) {
  const { layer, pieces } = state;
  const cells = new Map<number, number[]>();
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  const alphas = new Float32Array(count);
  const cols = 4096;

  for (let i = 0; i < count; i++) {
    const piece = pieces[i];
    const progress = Math.max(0, Math.min(1, piece.age / piece.life));
    const alpha = fadeAlpha(layer.fade, progress, piece.phase);
    alphas[i] = alpha;
    if (alpha <= 0.05) continue;
    const x = piece.x + piece.ox;
    const y = piece.y + piece.oy;
    xs[i] = x;
    ys[i] = y;
    const cx = Math.floor(x / LINK_DIST);
    const cy = Math.floor(y / LINK_DIST);
    const key = cy * cols + cx;
    const bucket = cells.get(key);
    if (bucket) bucket.push(i);
    else cells.set(key, [i]);
  }

  const [r, g, b] = sampleRgb(layer.colors, 0);
  const maxAlpha = mode === 'dark' ? 0.45 : 0.15;
  const maxDistSq = LINK_DIST * LINK_DIST;
  const links = new Uint8Array(count);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;

  for (const [key, bucket] of cells) {
    const cy = Math.floor(key / cols);
    const cx = key - cy * cols;
    const neighbors = [
      bucket,
      cells.get(cy * cols + (cx + 1)),
      cells.get((cy + 1) * cols + (cx - 1)),
      cells.get((cy + 1) * cols + cx),
      cells.get((cy + 1) * cols + (cx + 1)),
    ];
    for (let bi = 0; bi < bucket.length; bi++) {
      const i = bucket[bi];
      if (links[i] >= MAX_LINKS_PER_POINT) continue;
      for (let ni = 0; ni < neighbors.length; ni++) {
        const other = neighbors[ni];
        if (!other) continue;
        const start = ni === 0 ? bi + 1 : 0;
        for (let bj = start; bj < other.length; bj++) {
          const j = other[bj];
          if (links[i] >= MAX_LINKS_PER_POINT || links[j] >= MAX_LINKS_PER_POINT) continue;
          const dx = xs[i] - xs[j];
          const dy = ys[i] - ys[j];
          const d2 = dx * dx + dy * dy;
          if (d2 >= maxDistSq) continue;
          const alpha = (1 - Math.sqrt(d2) / LINK_DIST) * Math.min(alphas[i], alphas[j]) * maxAlpha;
          if (alpha <= 0.01) continue;
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(xs[i], ys[i]);
          ctx.lineTo(xs[j], ys[j]);
          ctx.stroke();
          links[i]++;
          links[j]++;
        }
      }
    }
  }

  if ((react === 'push' || react === 'pull') && pointer.alpha > 0.01) {
    const pcx = Math.floor(pointer.x / LINK_DIST);
    const pcy = Math.floor(pointer.y / LINK_DIST);
    const pMaxSq = POINTER_RADIUS * POINTER_RADIUS;
    let joined = 0;
    for (let dy = -1; dy <= 1 && joined < 6; dy++) {
      for (let dx = -1; dx <= 1 && joined < 6; dx++) {
        const bucket = cells.get((pcy + dy) * cols + (pcx + dx));
        if (!bucket) continue;
        for (const i of bucket) {
          if (joined >= 6) break;
          const distSq = (xs[i] - pointer.x) ** 2 + (ys[i] - pointer.y) ** 2;
          if (distSq >= pMaxSq) continue;
          const alpha = (1 - Math.sqrt(distSq) / POINTER_RADIUS) * alphas[i] * maxAlpha * pointer.alpha;
          if (alpha <= 0.01) continue;
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(pointer.x, pointer.y);
          ctx.lineTo(xs[i], ys[i]);
          ctx.stroke();
          joined++;
        }
      }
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
  mode: Mode,
  pointer: PointerState,
  react: BackdropReact,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const glowW = glowCanvas.width;
  const glowH = glowCanvas.height;
  let hasGlow = false;
  for (const state of states) {
    if (state.kind === 'particles' && state.layer.shape === 'glow') {
      hasGlow = true;
      break;
    }
  }
  if (hasGlow) {
    glowCtx.setTransform(1, 0, 0, 1, 0, 0);
    glowCtx.clearRect(0, 0, glowW, glowH);
  }

  for (const state of states) {
    const blendOp = state.layer.blend === 'light' && mode === 'dark' ? 'lighter' : 'source-over';
    if (state.kind === 'flame') {
      if (state.layer.shape === 'wave') {
        ctx.globalCompositeOperation = blendOp;
        ctx.globalAlpha = 1;
        drawWaves(ctx, state, width, height, pointer, react);
        continue;
      }
      if (state.layer.shape === 'grid') {
        ctx.globalCompositeOperation = blendOp;
        ctx.globalAlpha = 1;
        drawGrid(ctx, state, width, height, mode, pointer, react);
        continue;
      }
      (state.layer.shape === 'aurora' ? renderAuroraField : renderFlameField)(state);
      ctx.globalCompositeOperation = blendOp;
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(state.canvas, 0, 0, width, height);
      continue;
    }

    const { layer, sprites, baseAngle, pieces } = state;
    const isGlow = layer.shape === 'glow';
    const target = isGlow ? glowCtx : ctx;
    const scaleX = isGlow ? glowW / width : 1;
    const scaleY = isGlow ? glowH / height : 1;
    const count = Math.max(1, Math.round(pieces.length * budget));
    target.globalCompositeOperation = blendOp;

    if (layer.shape === 'link') {
      drawLinkLines(ctx, state, count, mode, pointer, react);
    }

    for (let i = 0; i < count; i++) {
      const piece = pieces[i];
      const progress = Math.max(0, Math.min(1, piece.age / piece.life));
      const alpha = fadeAlpha(layer.fade, progress, piece.phase);
      if (alpha <= 0.01) continue;
      const baseSize = Math.max(1, piece.size * (1 + (layer.grow / 100) * progress));
      const size = layer.shape === 'ember' && mode === 'light' ? baseSize * 1.45 : baseSize;
      const spriteIndex = Math.min(COLOR_STEPS - 1, Math.floor(progress * COLOR_STEPS));
      const sprite = sprites[spriteIndex];
      const drawX = piece.x + piece.ox;
      const drawY = piece.y + piece.oy;
      target.globalAlpha = alpha;

      if (isGlow) {
        const drawW = size * scaleX;
        const drawH = size * scaleY;
        target.drawImage(sprite, drawX * scaleX - drawW / 2, drawY * scaleY - drawH / 2, drawW, drawH);
      } else if (layer.shape === 'streak' || layer.spin > 0 || layer.shape === 'petal') {
        target.save();
        target.translate(drawX, drawY);
        target.rotate(layer.shape === 'streak' ? baseAngle : piece.angle);
        target.drawImage(sprite, -size / 2, -size / 2, size, size);
        target.restore();
      } else {
        target.drawImage(sprite, drawX - size / 2, drawY - size / 2, size, size);
      }
    }

    if (isGlow) {
      ctx.globalCompositeOperation = blendOp;
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(glowCanvas, 0, 0, width, height);
      glowCtx.setTransform(1, 0, 0, 1, 0, 0);
      glowCtx.clearRect(0, 0, glowW, glowH);
    }
  }

  const fieldLocalGlow = (react === 'push' || react === 'pull')
    && states.some(state => state.kind === 'flame' && (state.layer.shape === 'flame' || state.layer.shape === 'aurora'));
  if ((react === 'light' || fieldLocalGlow) && pointer.alpha > 0.01 && states.length > 0) {
    const [r, g, b] = sampleRgb(states[0].layer.colors, 0);
    const radius = react === 'light' ? 190 : 140;
    const peak = (mode === 'dark' ? 0.18 : 0.05) * pointer.alpha;
    const grad = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, radius);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${peak})`);
    grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${peak * 0.35})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.globalCompositeOperation = mode === 'dark' ? 'lighter' : 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pointer.x, pointer.y, radius, 0, Math.PI * 2);
    ctx.fill();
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
    const forcedQuery = window.matchMedia('(forced-colors: active)');
    let width = Math.max(1, window.innerWidth);
    let height = Math.max(1, window.innerHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    let budget = 1;
    let flameScale = 1;
    let halvings = 0;
    let frameTimes: number[] = [];
    let rafId = 0;
    let lastTime = 0;
    let lastDraw = 0;
    let pendingResize = false;
    let hasDrawn = false;

    function resizeCanvas() {
      const nextWidth = Math.max(1, window.innerWidth);
      const nextHeight = Math.max(1, window.innerHeight);
      const nextDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const changed = nextWidth !== width || nextHeight !== height || nextDpr !== dpr;
      const oldWidth = width;
      const oldHeight = height;
      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      glowCanvas.width = Math.max(1, Math.round(width * GLOW_SCALE));
      glowCanvas.height = Math.max(1, Math.round(height * GLOW_SCALE));
      return { changed, oldWidth, oldHeight };
    }

    resizeCanvas();
    const states = createLayers(backdrop, width, height, mode);

    for (let i = 0; i < 60; i++) {
      stepLayers(states, 0.15, 1, width, height, budget);
    }

    function isStatic(): boolean {
      return motion === 'off' || reducedQuery.matches;
    }

    function isSuspended(): boolean {
      return document.hidden || forcedQuery.matches;
    }

    function speedFactor(): number {
      return motion === 'lively' ? 1 : 0.6;
    }

    function applyPendingResize(): boolean {
      if (!pendingResize) return false;
      pendingResize = false;
      const { changed, oldWidth, oldHeight } = resizeCanvas();
      if (changed) resizeLayers(states, oldWidth, oldHeight, width, height, flameScale);
      return changed;
    }

    const react: BackdropReact = backdrop.react ?? 'none';
    const pointer: PointerState = { x: width * 0.5, y: height * 0.5, targetX: width * 0.5, targetY: height * 0.5, active: false, alpha: 0 };

    function renderOnce() {
      if (isSuspended()) return;
      drawLayers(ctx!, glowCanvas, glowCtx!, states, width, height, dpr, budget, mode, pointer, react);
      hasDrawn = true;
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
      lastDraw = 0;
    }

    function clearPointerEffects(): boolean {
      let hadEffect = pointer.alpha > 0;
      pointer.active = false;
      pointer.alpha = 0;
      for (const state of states) {
        if (state.kind !== 'particles') continue;
        for (const piece of state.pieces) {
          if (piece.ox !== 0 || piece.oy !== 0) {
            piece.ox = 0;
            piece.oy = 0;
            hadEffect = true;
          }
        }
      }
      return hadEffect;
    }

    function tick(now: number) {
      rafId = 0;
      if (isSuspended()) return;
      const resized = applyPendingResize();
      if (isStatic()) {
        const cleared = clearPointerEffects();
        if (resized || cleared || !hasDrawn) renderOnce();
        return;
      }
      if (lastDraw && now - lastDraw < FRAME_MS) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
      lastTime = now;
      lastDraw = now;

      const start = performance.now();
      if (dt > 0) {
        if (react !== 'none') {
          const follow = Math.min(1, dt * (react === 'light' ? 7 : 12));
          pointer.x += (pointer.targetX - pointer.x) * follow;
          pointer.y += (pointer.targetY - pointer.y) * follow;
          const targetAlpha = pointer.active ? 1 : 0;
          pointer.alpha += (targetAlpha - pointer.alpha) * Math.min(1, dt * 6);
          if (pointer.alpha < 0.005) pointer.alpha = 0;
        }
        stepLayers(states, dt, speedFactor(), width, height, budget, pointer, react);
      }
      renderOnce();
      const elapsed = performance.now() - start;

      if (halvings < 2) {
        frameTimes.push(elapsed);
        if (frameTimes.length >= BUDGET_WINDOW) {
          const avg = frameTimes.reduce((sum, v) => sum + v, 0) / frameTimes.length;
          frameTimes = [];
          if (avg > BUDGET_LIMIT_MS) {
            halvings++;
            budget *= 0.5;
            flameScale *= 0.7;
            for (const state of states) {
              if (state.kind === 'flame') resizeFlameField(state, width, height, flameScale);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    }

    function syncRunning() {
      stopLoop();
      if (isSuspended()) return;
      const resized = applyPendingResize();
      if (isStatic()) {
        const cleared = clearPointerEffects();
        if (resized || cleared || !hasDrawn) renderOnce();
        return;
      }
      if (resized || !hasDrawn) renderOnce();
      rafId = window.requestAnimationFrame(tick);
    }

    function onResize() {
      pendingResize = true;
      if (isSuspended()) return;
      if (!rafId) rafId = window.requestAnimationFrame(tick);
    }

    function onPointerMove(event: PointerEvent) {
      if (isStatic() || isSuspended()) return;
      pointer.targetX = event.clientX;
      pointer.targetY = event.clientY;
      if (!pointer.active) {
        pointer.x = event.clientX;
        pointer.y = event.clientY;
      }
      pointer.active = true;
    }

    function onPointerLeave() {
      pointer.active = false;
    }

    syncRunning();
    window.addEventListener('resize', onResize);
    if (react !== 'none') {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
      window.addEventListener('blur', onPointerLeave);
    }
    document.addEventListener('visibilitychange', syncRunning);
    reducedQuery.addEventListener('change', syncRunning);
    forcedQuery.addEventListener('change', syncRunning);

    return () => {
      stopLoop();
      window.removeEventListener('resize', onResize);
      if (react !== 'none') {
        window.removeEventListener('pointermove', onPointerMove);
        document.documentElement.removeEventListener('pointerleave', onPointerLeave);
        window.removeEventListener('blur', onPointerLeave);
      }
      document.removeEventListener('visibilitychange', syncRunning);
      reducedQuery.removeEventListener('change', syncRunning);
      forcedQuery.removeEventListener('change', syncRunning);
    };
  }, [backdrop, motion, mode]);

  if (!backdrop || backdrop.strength <= 0) return null;
  return <canvas ref={ref} aria-hidden="true" className="workspace-backdrop" />;
}
