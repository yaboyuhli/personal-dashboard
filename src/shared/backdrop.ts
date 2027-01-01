import { z } from 'zod';

export const backdropShapes = [
  'flame', 'aurora', 'wave', 'grid', 'glow', 'dot', 'streak', 'flake', 'petal', 'bubble', 'star', 'ember', 'code', 'link',
] as const;
export type BackdropShape = typeof backdropShapes[number];
// These fill the window's width as one moving field instead of single pieces.
export const backdropFields = ['flame', 'aurora', 'wave', 'grid'] as const;
export const backdropReacts = ['none', 'push', 'pull', 'light'] as const;
export type BackdropReact = typeof backdropReacts[number];

export const backdropOrigins = ['bottom', 'top', 'everywhere'] as const;
export const backdropFades = ['in_out', 'out', 'twinkle'] as const;
export const backdropBlends = ['normal', 'light'] as const;
export const backdropPieceLimit = 250;

const hexColor = z.string().length(7).regex(/^#[0-9a-f]{6}$/i);
const range = (min: number, max: number) =>
  z.tuple([z.number().min(min).max(max), z.number().min(min).max(max)])
    .refine(([low, high]) => low <= high);

// For shape 'flame' and 'aurora' (a continuous noise field, not discrete pieces):
// amount controls how closed/dense the fire is, size is height in percent of the window (5..100),
// speed controls upward rise, sway controls how much tongues lean and wander, direction stays 0,
// and life, fade, grow and from are ignored. For 'wave', amount is the number of waves behind each other (2..8),
// speed how fast they roll and sway how high the crests are.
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
}).refine(
  ({ shape, size }) => !backdropFields.some(field => field === shape) || (size[0] >= 5 && size[1] <= 100),
  'The size of flame, aurora, wave and grid is a height in percent, from 5 to 100',
).refine(
  ({ shape, amount }) => shape !== 'link' || amount <= 120,
  'Link layers may have at most 120 points',
);

export const backdropSchema = z.strictObject({
  strength: z.number().min(0).max(100),
  layers: z.array(backdropLayerSchema).min(1).max(3),
  react: z.enum(backdropReacts).optional(),
}).refine(
  ({ layers }) => layers.reduce((sum, layer) => sum + layer.amount, 0) <= backdropPieceLimit,
  'Total backdrop pieces may not exceed 250',
).refine(
  ({ layers }) => layers.filter(({ shape }) => backdropFields.some(field => field === shape)).length <= 1,
  'At most one flame, aurora, wave or grid layer is allowed',
);

export type BackdropLayer = z.infer<typeof backdropLayerSchema>;
export type Backdrop = z.infer<typeof backdropSchema>;

export const backdropPresetNames = ['fire', 'aurora', 'waves', 'grid', 'network', 'snow', 'rain', 'stars', 'bubbles', 'petals', 'code'] as const;
export type BackdropPresetName = typeof backdropPresetNames[number];

export const backdropPresets: Record<BackdropPresetName, Backdrop> = {
  fire: backdropSchema.parse({
    strength: 90,
    layers: [
      {
        shape: 'glow',
        colors: ['#ff7a18', '#b8250a'],
        amount: 14,
        size: [140, 260],
        speed: 35,
        direction: 0,
        sway: 25,
        spin: 0,
        from: 'bottom',
        life: [2.5, 4.5],
        fade: 'in_out',
        grow: -20,
        blend: 'light',
      },
      {
        shape: 'flame',
        colors: ['#fff4b8', '#ff8c1a', '#d9260d', '#5c0804'],
        amount: 85,
        size: [20, 45],
        speed: 110,
        direction: 0,
        sway: 55,
        spin: 0,
        from: 'bottom',
        life: [1, 2],
        fade: 'out',
        grow: 0,
        blend: 'light',
      },
      {
        shape: 'ember',
        colors: ['#fff0a8', '#ff8c24', '#c92a0e'],
        amount: 40,
        size: [2.5, 6],
        speed: 105,
        direction: 0,
        sway: 75,
        spin: 20,
        from: 'bottom',
        life: [3.0, 7.0],
        fade: 'out',
        grow: -35,
        blend: 'light',
      },
    ],
  }),
  aurora: backdropSchema.parse({
    strength: 85,
    layers: [
      {
        shape: 'star', colors: ['#ffffff', '#c7d2fe'], amount: 60, size: [2, 5], speed: 0, direction: 0, sway: 0, spin: 0,
        from: 'everywhere', life: [6, 14], fade: 'twinkle', grow: 0, blend: 'normal',
      },
      {
        shape: 'aurora', colors: ['#5ef2b2', '#2dd4bf', '#6d5dfc', '#c050d6'], amount: 85, size: [30, 50], speed: 40, direction: 0,
        sway: 50, spin: 0, from: 'everywhere', life: [5, 10], fade: 'in_out', grow: 0, blend: 'light',
      },
    ],
  }),
  waves: backdropSchema.parse({
    strength: 75,
    layers: [
      {
        shape: 'wave', colors: ['#7cc7e8', '#3d9fd3', '#1f6fb2', '#124a86'], amount: 5, size: [12, 34], speed: 40, direction: 0,
        sway: 45, spin: 0, from: 'bottom', life: [5, 10], fade: 'in_out', grow: 0, blend: 'normal',
      },
      {
        shape: 'bubble', colors: ['#d8f1fb', '#a5dcf2'], amount: 16, size: [5, 14], speed: 30, direction: 0, sway: 40, spin: 0,
        from: 'bottom', life: [6, 12], fade: 'in_out', grow: 10, blend: 'normal',
      },
    ],
  }),
  grid: backdropSchema.parse({
    strength: 80,
    layers: [
      {
        shape: 'star', colors: ['#f5d0fe', '#a5f3fc'], amount: 24, size: [2, 5], speed: 0, direction: 0, sway: 0, spin: 0,
        from: 'everywhere', life: [6, 14], fade: 'twinkle', grow: 0, blend: 'light',
      },
      {
        shape: 'grid', colors: ['#ec4899', '#a855f7', '#22d3ee'], amount: 70, size: [30, 44], speed: 60, direction: 0,
        sway: 25, spin: 0, from: 'bottom', life: [5, 10], fade: 'in_out', grow: 0, blend: 'light',
      },
    ],
  }),
  network: backdropSchema.parse({
    strength: 75,
    layers: [
      {
        shape: 'link', colors: ['#38bdf8', '#818cf8'], amount: 55, size: [3, 6], speed: 18, direction: 45, sway: 35, spin: 0,
        from: 'everywhere', life: [12, 24], fade: 'in_out', grow: 0, blend: 'light',
      },
    ],
  }),
  snow: backdropSchema.parse({
    strength: 75,
    layers: [
      {
        shape: 'flake',
        colors: ['#ffffff', '#c8daf5'],
        amount: 70,
        size: [4, 8],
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
        colors: ['#ffffff', '#d8e7fc'],
        amount: 35,
        size: [9, 16],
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
        colors: ['#ffffff', '#d4e4fa'],
        amount: 14,
        size: [24, 44],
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
    strength: 65,
    layers: [
      {
        shape: 'streak',
        colors: ['#8cb6e8', '#5a8bc4'],
        amount: 95,
        size: [16, 26],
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
        colors: ['#b8d4f5', '#76a4db'],
        amount: 45,
        size: [26, 42],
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
    strength: 90,
    layers: [
      {
        shape: 'dot',
        colors: ['#ffffff', '#c8dcff', '#fff0c2'],
        amount: 120,
        size: [1.5, 4],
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
        colors: ['#ffffff', '#d4e4ff', '#ffe6a8'],
        amount: 18,
        size: [8, 16],
        speed: 1,
        direction: 280,
        sway: 0,
        spin: 4,
        from: 'everywhere',
        life: [8, 20],
        fade: 'twinkle',
        grow: 10,
        blend: 'light',
      },
      {
        shape: 'star',
        colors: ['#ffffff', '#c8dcff'],
        amount: 4,
        size: [6, 10],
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
    strength: 70,
    layers: [
      {
        shape: 'bubble',
        colors: ['#8ecdf5', '#b8a4f2', '#7ad9ca'],
        amount: 40,
        size: [14, 36],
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
        colors: ['#b5e2fa', '#ffffff'],
        amount: 30,
        size: [6, 12],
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
  code: backdropSchema.parse({
    strength: 75,
    layers: [
      {
        shape: 'code', colors: ['#1c7a3a', '#0f5a28'], amount: 60, size: [70, 120], speed: 60, direction: 180, sway: 0, spin: 0,
        from: 'top', life: [8, 16], fade: 'in_out', grow: 0, blend: 'normal',
      },
      {
        shape: 'code', colors: ['#5dff8f', '#22c55e'], amount: 30, size: [130, 210], speed: 120, direction: 180, sway: 0, spin: 0,
        from: 'top', life: [6, 12], fade: 'in_out', grow: 0, blend: 'normal',
      },
    ],
  }),
  petals: backdropSchema.parse({
    strength: 70,
    layers: [
      {
        shape: 'petal',
        colors: ['#f29cb8', '#e87ca0', '#f8b4c8'],
        amount: 38,
        size: [11, 22],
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
        colors: ['#f6b8cc', '#e588a8'],
        amount: 24,
        size: [7, 13],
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
  const scaledAmounts = base.layers.map(layer => {
    const [least, most] = layer.shape === 'wave' ? [2, 8] : layer.shape === 'link' ? [1, 120] : [1, 150];
    return Math.max(least, Math.min(most, Math.round(layer.amount * amountScale)));
  });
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
    ...(base.react ? { react: base.react } : {}),
    layers: base.layers.map((layer, index) => ({
      ...layer,
      amount: scaledAmounts[index],
      speed: Math.max(0, Math.min(400, Math.round(layer.speed * speedScale))),
    })),
  };
}
