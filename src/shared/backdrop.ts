import { z } from 'zod';

export const backdropShapes = [
  'glow', 'dot', 'streak', 'flake', 'petal', 'bubble', 'star', 'ember',
] as const;
export type BackdropShape = typeof backdropShapes[number];

export const backdropOrigins = ['bottom', 'top', 'everywhere'] as const;
export const backdropFades = ['in_out', 'out', 'twinkle'] as const;
export const backdropBlends = ['normal', 'light'] as const;
export const backdropPieceLimit = 250;

const hexColor = z.string().length(7).regex(/^#[0-9a-f]{6}$/i);
const range = (min: number, max: number) =>
  z.tuple([z.number().min(min).max(max), z.number().min(min).max(max)])
    .refine(([low, high]) => low <= high);

export const backdropLayerSchema = z.strictObject({
  shape: z.enum(backdropShapes),
  colors: z.array(hexColor).min(1).max(4),
  amount: z.number().int().min(1).max(150),
  size: range(1, 400),
  speed: z.number().min(0).max(400),
  direction: z.number().min(0).max(359),
  sway: z.number().min(0).max(100),
  spin: z.number().min(0).max(100),
  from: z.enum(backdropOrigins),
  life: range(0.5, 30),
  fade: z.enum(backdropFades),
  grow: z.number().min(-100).max(100),
  blend: z.enum(backdropBlends),
});

export const backdropSchema = z.strictObject({
  strength: z.number().min(0).max(100),
  layers: z.array(backdropLayerSchema).min(1).max(3),
}).refine(
  ({ layers }) => layers.reduce((sum, layer) => sum + layer.amount, 0) <= backdropPieceLimit,
);

export type BackdropLayer = z.infer<typeof backdropLayerSchema>;
export type Backdrop = z.infer<typeof backdropSchema>;

export const backdropPresetNames = ['fire', 'snow', 'rain', 'stars', 'bubbles', 'petals'] as const;
export type BackdropPresetName = typeof backdropPresetNames[number];

export const backdropPresets: Record<BackdropPresetName, Backdrop> = {
  fire: backdropSchema.parse({
    strength: 85,
    layers: [
      {
        shape: 'glow',
        colors: ['#fff2b2', '#ff9a2e', '#d9381e', '#6e1108'],
        amount: 55,
        size: [90, 220],
        speed: 140,
        direction: 0,
        sway: 45,
        spin: 0,
        from: 'bottom',
        life: [1.1, 2.2],
        fade: 'out',
        grow: -65,
        blend: 'light',
      },
      {
        shape: 'glow',
        colors: ['#fff8d6', '#ffb338', '#e04819'],
        amount: 28,
        size: [55, 130],
        speed: 110,
        direction: 0,
        sway: 35,
        spin: 0,
        from: 'bottom',
        life: [0.8, 1.5],
        fade: 'out',
        grow: -75,
        blend: 'light',
      },
      {
        shape: 'ember',
        colors: ['#fff0a8', '#ff8c24', '#c92a0e'],
        amount: 45,
        size: [3, 7],
        speed: 95,
        direction: 0,
        sway: 75,
        spin: 20,
        from: 'bottom',
        life: [2.5, 6.5],
        fade: 'out',
        grow: -40,
        blend: 'light',
      },
    ],
  }),
  snow: backdropSchema.parse({
    strength: 70,
    layers: [
      {
        shape: 'flake',
        colors: ['#ffffff', '#dce8ff'],
        amount: 70,
        size: [3, 7],
        speed: 28,
        direction: 185,
        sway: 35,
        spin: 25,
        from: 'top',
        life: [12, 22],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
      {
        shape: 'flake',
        colors: ['#ffffff', '#eef5ff'],
        amount: 35,
        size: [8, 14],
        speed: 48,
        direction: 188,
        sway: 50,
        spin: 40,
        from: 'top',
        life: [8, 15],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
      {
        shape: 'glow',
        colors: ['#ffffff', '#e6f0ff'],
        amount: 14,
        size: [22, 42],
        speed: 72,
        direction: 190,
        sway: 60,
        spin: 0,
        from: 'top',
        life: [6, 11],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
    ],
  }),
  rain: backdropSchema.parse({
    strength: 60,
    layers: [
      {
        shape: 'streak',
        colors: ['#a8c8f0', '#7ca4d8'],
        amount: 95,
        size: [14, 24],
        speed: 320,
        direction: 194,
        sway: 0,
        spin: 0,
        from: 'top',
        life: [1.5, 2.8],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
      {
        shape: 'streak',
        colors: ['#cfe2fa', '#92b8e8'],
        amount: 45,
        size: [24, 38],
        speed: 390,
        direction: 195,
        sway: 0,
        spin: 0,
        from: 'top',
        life: [1.0, 2.0],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
    ],
  }),
  stars: backdropSchema.parse({
    strength: 85,
    layers: [
      {
        shape: 'dot',
        colors: ['#ffffff', '#d8e6ff', '#fff2cc'],
        amount: 95,
        size: [2, 4],
        speed: 2,
        direction: 280,
        sway: 0,
        spin: 0,
        from: 'everywhere',
        life: [6, 16],
        fade: 'twinkle',
        grow: 0,
        blend: 'light',
      },
      {
        shape: 'star',
        colors: ['#ffffff', '#e6f0ff', '#ffe8b6'],
        amount: 28,
        size: [6, 12],
        speed: 1,
        direction: 280,
        sway: 0,
        spin: 5,
        from: 'everywhere',
        life: [8, 20],
        fade: 'twinkle',
        grow: 10,
        blend: 'light',
      },
      {
        shape: 'star',
        colors: ['#ffffff', '#cfe2ff'],
        amount: 4,
        size: [5, 9],
        speed: 18,
        direction: 255,
        sway: 5,
        spin: 10,
        from: 'everywhere',
        life: [10, 22],
        fade: 'in_out',
        grow: 0,
        blend: 'light',
      },
    ],
  }),
  bubbles: backdropSchema.parse({
    strength: 65,
    layers: [
      {
        shape: 'bubble',
        colors: ['#b8e4ff', '#d8c8ff', '#a8f0e4'],
        amount: 40,
        size: [12, 34],
        speed: 38,
        direction: 0,
        sway: 55,
        spin: 10,
        from: 'bottom',
        life: [8, 18],
        fade: 'in_out',
        grow: 15,
        blend: 'normal',
      },
      {
        shape: 'bubble',
        colors: ['#d6f2ff', '#ffffff'],
        amount: 30,
        size: [5, 11],
        speed: 58,
        direction: 0,
        sway: 40,
        spin: 0,
        from: 'bottom',
        life: [6, 14],
        fade: 'in_out',
        grow: 10,
        blend: 'normal',
      },
    ],
  }),
  petals: backdropSchema.parse({
    strength: 65,
    layers: [
      {
        shape: 'petal',
        colors: ['#f8b4c8', '#ffd2df', '#f29cb8'],
        amount: 38,
        size: [10, 20],
        speed: 36,
        direction: 162,
        sway: 75,
        spin: 65,
        from: 'top',
        life: [10, 20],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
      {
        shape: 'petal',
        colors: ['#ffd9e6', '#f4a8c0'],
        amount: 24,
        size: [6, 11],
        speed: 24,
        direction: 168,
        sway: 60,
        spin: 50,
        from: 'top',
        life: [14, 24],
        fade: 'in_out',
        grow: 0,
        blend: 'normal',
      },
    ],
  }),
};

function channels(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function toHex(rgb: readonly [number, number, number]): string {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function mixHex(first: string, second: string, amount: number): string {
  const a = channels(first);
  const b = channels(second);
  return toHex([
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ]);
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(value => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Collect every colour the backdrop can paint, including additive sums for 'light' layers.
export function backdropWorstColors(backdrop: Backdrop): string[] {
  const unique = new Set<string>();
  const allLight: [number, number, number] = [0, 0, 0];
  let hasLight = false;
  for (const layer of backdrop.layers) {
    const layerSum: [number, number, number] = [0, 0, 0];
    for (const color of layer.colors) {
      const lower = color.toLowerCase();
      unique.add(lower);
      if (layer.blend === 'light') {
        hasLight = true;
        const [r, g, b] = channels(lower);
        layerSum[0] = Math.min(255, layerSum[0] + r);
        layerSum[1] = Math.min(255, layerSum[1] + g);
        layerSum[2] = Math.min(255, layerSum[2] + b);
        allLight[0] = Math.min(255, allLight[0] + r);
        allLight[1] = Math.min(255, allLight[1] + g);
        allLight[2] = Math.min(255, allLight[2] + b);
      }
    }
    if (layer.blend === 'light') unique.add(toHex(layerSum));
  }
  if (hasLight) unique.add(toHex(allLight));
  return [...unique];
}

// Highest canvas opacity (0..100) that keeps every text colour at >= 4.5 contrast
// over the worst mix of the page background and the backdrop's colours, never above strength.
export function backdropOpacity(
  palette: { background: string },
  backdrop: Backdrop | undefined,
  texts: readonly string[],
): number {
  if (!backdrop || backdrop.strength <= 0) return 0;
  const samples = backdropWorstColors(backdrop);
  let amount = Math.min(100, Math.floor(backdrop.strength));
  while (amount > 0 && samples.some(sample => {
    const mixed = mixHex(palette.background, sample, amount / 100);
    return texts.some(text => contrastRatio(text, mixed) < 4.5);
  })) {
    amount--;
  }
  return amount;
}

function sameLayerShape(a: BackdropLayer, b: BackdropLayer): boolean {
  return a.shape === b.shape
    && a.from === b.from
    && a.fade === b.fade
    && a.blend === b.blend
    && a.direction === b.direction
    && a.sway === b.sway
    && a.spin === b.spin
    && a.grow === b.grow
    && a.size[0] === b.size[0] && a.size[1] === b.size[1]
    && a.life[0] === b.life[0] && a.life[1] === b.life[1]
    && a.colors.length === b.colors.length
    && a.colors.every((c, i) => c.toLowerCase() === b.colors[i].toLowerCase());
}

export function matchBackdropPreset(backdrop: Backdrop | undefined): BackdropPresetName | 'none' | 'custom' {
  if (!backdrop) return 'none';
  for (const name of backdropPresetNames) {
    const preset = backdropPresets[name];
    if (preset.layers.length === backdrop.layers.length
      && preset.layers.every((layer, index) => sameLayerShape(layer, backdrop.layers[index]))) {
      return name;
    }
  }
  return 'custom';
}

export function scaleBackdrop(base: Backdrop, speedScale: number, amountScale: number, strength = base.strength): Backdrop {
  const scaledAmounts = base.layers.map(layer => Math.max(1, Math.min(150, Math.round(layer.amount * amountScale))));
  let total = scaledAmounts.reduce((sum, n) => sum + n, 0);
  if (total > backdropPieceLimit) {
    const ratio = backdropPieceLimit / total;
    for (let i = 0; i < scaledAmounts.length; i++) {
      scaledAmounts[i] = Math.max(1, Math.floor(scaledAmounts[i] * ratio));
    }
    total = scaledAmounts.reduce((sum, n) => sum + n, 0);
    for (let i = 0; total > backdropPieceLimit && i < scaledAmounts.length; i++) {
      const cut = Math.min(scaledAmounts[i] - 1, total - backdropPieceLimit);
      scaledAmounts[i] -= cut;
      total -= cut;
    }
  }
  return {
    strength: Math.max(0, Math.min(100, Math.round(strength))),
    layers: base.layers.map((layer, index) => ({
      ...layer,
      amount: scaledAmounts[index],
      speed: Math.max(0, Math.min(400, Math.round(layer.speed * speedScale))),
    })),
  };
}
