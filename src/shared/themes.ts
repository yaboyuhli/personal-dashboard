import { z } from 'zod';
import { backdropPresets, backdropSchema, type Backdrop } from './backdrop.ts';
import { themeText } from './theme-text.ts';

export const fontNames = ['sans', 'serif', 'rounded', 'mono', 'elegant', 'clean'] as const;
export type FontName = typeof fontNames[number];
const sansStack = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const serifStack = 'Georgia, Cambria, "Times New Roman", serif';
export const fontStacks: Record<FontName, string> = {
  sans: sansStack,
  serif: serifStack,
  rounded: 'ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif',
  mono: 'ui-monospace, Consolas, monospace',
  elegant: `'Instrument Serif', ${serifStack}`,
  clean: `'Instrument Sans', ${sansStack}`,
};
export const modes = ['light', 'dark'] as const;
export type Mode = typeof modes[number];
export const themeFrames = ['soft', 'tech', 'holo'] as const;
export type ThemeFrame = typeof themeFrames[number];
export const themeLimit = 50;
export const radiusLimit = 24;
export const glowLimit = 100;
const color = z.string().length(7).regex(/^#[0-9a-f]{6}$/i);
const palette = z.strictObject({ background: color, card: color, text: color, accent: color, glow: color });
export const themeSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().trim().min(1).max(40),
  light: palette,
  dark: palette,
  headingFont: z.enum(fontNames),
  textFont: z.enum(fontNames),
  radius: z.number().int().min(0).max(radiusLimit),
  glow: z.number().int().min(0).max(glowLimit),
  frame: z.enum(themeFrames).optional(),
  backdrop: backdropSchema.optional(),
});
export type Theme = z.infer<typeof themeSchema>;
export type Palette = Theme['light'];
const builtInIds = ['calm', 'plum', 'forest', 'sand', 'ember', 'night', 'neon', 'orbit', 'hologram', 'terminal'] as const;
const ownId = z.uuid();
export const themeCollectionSchema = z.strictObject({
  active: z.union([z.enum(builtInIds), ownId]),
  themes: z.array(z.strictObject({ id: ownId, theme: themeSchema })).max(themeLimit),
}).refine(({ active, themes }) => new Set(themes.map(({ id }) => id)).size === themes.length &&
  (builtInIds.some(id => id === active) || themes.some(({ id }) => id === active)));
export type ThemeCollection = z.infer<typeof themeCollectionSchema>;
export const defaultThemes: ThemeCollection = { active: 'plum', themes: [] };

function colors(background: string, card: string, text: string, accent: string, glow: string): Palette {
  return { background, card, text, accent, glow };
}

function preset(name: string, light: Palette, dark: Palette, headingFont: Theme['headingFont'],
  textFont: Theme['textFont'], radius: number, glow: number, backdrop?: Backdrop, frame?: ThemeFrame): Theme {
  return themeSchema.parse({
    version: 1, name, light, dark, headingFont, textFont, radius, glow,
    ...(frame ? { frame } : {}),
    ...(backdrop ? { backdrop } : {}),
  });
}

export const builtInThemes = [
  { id: 'calm', theme: preset(themeText.presets.calm,
    colors('#f6f7fb', '#ffffff', '#181b29', '#4353c8', '#6c47c2'),
    colors('#0e1018', '#161925', '#eef0f8', '#8fa2ff', '#b79cff'), 'sans', 'sans', 10, 16) },
  { id: 'plum', theme: preset(themeText.presets.plum,
    colors('#faf1f7', '#fffaff', '#341b30', '#883868', '#b8539b'),
    colors('#211020', '#321a31', '#faeaf5', '#f2a9d4', '#d36bb9'), 'elegant', 'clean', 14, 14) },
  { id: 'forest', theme: preset(themeText.presets.forest,
    colors('#edf5ec', '#f8fdf6', '#183526', '#286243', '#439d60'),
    colors('#10221b', '#1b3025', '#e3f4e8', '#8bdaa8', '#4daa75'), 'rounded', 'sans', 20, 8) },
  { id: 'sand', theme: preset(themeText.presets.sand,
    colors('#f7ecdb', '#fffaec', '#30251a', '#833f19', '#cf8741'),
    colors('#241b13', '#35291b', '#fff1dc', '#ffc07e', '#ca8646'), 'mono', 'sans', 4, 5) },
  { id: 'ember', theme: preset(themeText.presets.ember,
    colors('#fbf5ee', '#fffbf6', '#2b1912', '#9e3b18', '#d96b27'),
    colors('#120d0b', '#1e1613', '#faf0e6', '#ff9a52', '#e85d22'), 'elegant', 'clean', 12, 14,
    backdropPresets.fire) },
  { id: 'night', theme: preset(themeText.presets.night,
    colors('#eef4fc', '#f8fbff', '#13203d', '#2c56a8', '#5a86d6'),
    colors('#0b1021', '#141c36', '#eef3ff', '#8bb4ff', '#6e8fff'), 'clean', 'sans', 14, 16,
    backdropPresets.stars) },
  { id: 'neon', theme: preset(themeText.presets.neon,
    colors('#faf5ff', '#ffffff', '#1e1033', '#a21caf', '#0891b2'),
    colors('#0e0a1a', '#17112b', '#f5f0ff', '#f472b6', '#22d3ee'), 'clean', 'sans', 6, 22,
    { ...backdropPresets.grid, react: 'light' }, 'tech') },
  { id: 'orbit', theme: preset(themeText.presets.orbit,
    colors('#f0f7ff', '#ffffff', '#0c1c36', '#0369a1', '#0284c7'),
    colors('#070c16', '#0f172a', '#e8f4ff', '#38bdf8', '#22d3ee'), 'mono', 'sans', 6, 18,
    { ...backdropPresets.network, react: 'pull' }, 'tech') },
  { id: 'hologram', theme: preset(themeText.presets.hologram,
    colors('#f4f7fb', '#ffffff', '#141926', '#0f766e', '#9333ea'),
    colors('#101218', '#191d26', '#eef4f8', '#5eead4', '#c084fc'), 'clean', 'sans', 12, 20,
    { ...backdropPresets.aurora, react: 'light' }, 'holo') },
  { id: 'terminal', theme: preset(themeText.presets.terminal,
    colors('#f2fbf4', '#ffffff', '#0a2614', '#15803d', '#16a34a'),
    colors('#060a07', '#0d1510', '#dcfce7', '#4ade80', '#22c55e'), 'mono', 'mono', 2, 14,
    backdropPresets.code, 'tech') },
];

export function activeTheme(value: ThemeCollection) {
  return [...builtInThemes, ...value.themes].find(({ id }) => id === value.active) ?? builtInThemes[1];
}

function channels(hex: string) {
  return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
}

function mix(first: string, second: string, amount: number) {
  const target = channels(second);
  return '#' + channels(first).map((value, index) =>
    Math.round(value + (target[index] - value) * amount).toString(16).padStart(2, '0')).join('');
}

// The glow sits behind page text, so it may only be as strong as that text allows.
export function pageGlow(p: Palette, strength: number, texts: readonly string[]) {
  let amount = Math.min(strength, 16);
  while (amount > 0 && texts.some(text => contrast(text, mix(p.background, p.glow, amount / 100)) < 4.5)) amount--;
  return amount;
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map(value => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(first: string, second: string) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Find the closest passing step toward black or white, with a neutral fallback
// for palettes whose surfaces span both ends of the luminance range.
export function suggestColor(color: string, surfaces: readonly string[], minimum = 4.5) {
  const passes = (value: string) => surfaces.every(surface => contrast(value, surface) >= minimum);
  for (let step = 0; step <= 255; step++) {
    for (const end of ['#000000', '#ffffff']) {
      const candidate = mix(color, end, step / 255);
      if (passes(candidate)) return candidate;
    }
  }
  for (let step = 0; step <= 255; step++) {
    const neutral = mix('#000000', '#ffffff', step / 255);
    if (passes(neutral)) return neutral;
  }
}

export function deriveColors(p: Palette, mode: Mode, calm = false) {
  const dark = mode === 'dark';
  const canvas = p.background;
  const card = p.card;
  const subtle = calm ? (dark ? '#1e2233' : '#eef0f8') : mix(canvas, card, 0.5);
  const hover = calm ? (dark ? '#262b40' : '#e5e8f5') : mix(card, p.text, 0.08);
  const soft = calm
    ? mix(subtle, p.accent, dark ? 0.14 : 0.1)
    : mix(subtle, p.accent, 0.08);
  const surfaces = [canvas, card, subtle, hover, soft];
  const mutedSeed = calm ? (dark ? '#a9b0c7' : '#4d536a') : mix(p.text, card, 0.25);
  const onAccentSeed = dark ? '#0e1018' : '#ffffff';
  const onAccent = suggestColor(onAccentSeed, [p.accent])!;
  const hoverSeed = calm ? (dark ? '#a7b6ff' : '#3644b0') : mix(p.accent, onAccent, 0.08);
  const accentHover = suggestColor(onAccent, [p.accent, hoverSeed]) ? hoverSeed : p.accent;
  const fieldSeed = mix(card, p.text, 0.35);
  return {
    subtle, hover, soft, surfaces, accentHover,
    muted: suggestColor(mutedSeed, surfaces) ?? suggestColor(mutedSeed, [card])!,
    link: suggestColor(p.accent, surfaces) ?? suggestColor(p.accent, [card])!,
    ring: suggestColor(p.accent, surfaces, 3),
    field: suggestColor(fieldSeed, surfaces, 3),
    onAccent: suggestColor(onAccent, [p.accent, accentHover]) ?? onAccent,
  };
}

// If a palette has no single readable foreground across its surfaces, first
// remove derived tints, then use the canvas for the card until the palette is fixed.
export function renderColors(p: Palette, mode: Mode, calm: boolean) {
  const derived = deriveColors(p, mode, calm);
  if (suggestColor(p.text, derived.surfaces)) return { ...derived, card: p.card };
  const surfaces = [p.background, p.card];
  const card = suggestColor(p.text, surfaces) ? p.card : p.background;
  const against = [p.background, card];
  return {
    ...derived, card, subtle: p.background, hover: card, soft: card,
    muted: suggestColor(derived.muted, against)!,
    link: suggestColor(p.accent, against)!,
    ring: suggestColor(p.accent, against, 3)!,
    field: suggestColor(p.text, against, 3)!,
  };
}

// Bound source-over paint and blur by channel. Additive paint can saturate
// channels, including where the glow buffer or the pointer light overlaps.
function backdropBounds(p: Palette, mode: Mode, glow: number, backdrop?: Backdrop) {
  if (!backdrop?.strength) {
    const canvas = channels(p.background);
    const lit = channels(mix(p.background, p.glow, glow / 100));
    return [Math.min, Math.max].map(extreme => '#' + canvas.map((value, index) =>
      extreme(value, lit[index]).toString(16).padStart(2, '0')).join(''));
  }
  const paints = backdrop.layers.flatMap(layer => {
    const colors = [...layer.colors];
    if (layer.shape === 'dot' || layer.shape === 'link' || layer.shape === 'star') {
      colors.push(mode === 'dark' ? '#ffffff' : '#82afeb');
    }
    if (layer.shape === 'bubble') colors.push('#ffffff');
    if (layer.shape === 'ember') colors.push(mode === 'dark' ? '#ffffff' : '#7a1604');
    return colors;
  }).map(channels);
  const additive = mode === 'dark' && (
    backdrop.layers.some(layer => layer.blend === 'light') ||
    backdrop.react === 'light' || (
      (backdrop.react === 'push' || backdrop.react === 'pull') &&
      backdrop.layers.some(layer => layer.shape === 'flame' || layer.shape === 'aurora')
    )
  );
  const canvas = channels(p.background);
  return [false, true].map(upper => '#' + canvas.map((base, index) => {
    const extremes = [base, ...paints.map(color => color[index])];
    const limit = upper ? (additive ? 255 : Math.max(...extremes)) : Math.min(...extremes);
    const value = base + (limit - base) * backdrop.strength / 100;
    return (upper ? Math.ceil(value) : Math.floor(value)).toString(16).padStart(2, '0');
  }).join(''));
}

export function seeThroughColors(p: Palette, mode: Mode, calm: boolean, glow: number,
  backdrop?: Backdrop, overlaps = false) {
  const c = renderColors(p, mode, calm);
  // Home cards can overlap one another, including the contents of other cards.
  const behind = overlaps ? ['#000000', '#ffffff'] : backdropBounds(p, mode, glow, backdrop);
  const states = [c.card, c.subtle, c.hover, c.soft];
  const passes = (color: string, low: string, high: string, minimum: number) =>
    (luminance(color) <= luminance(low) && contrast(color, low) >= minimum) ||
    (luminance(color) >= luminance(high) && contrast(color, high) >= minimum);
  for (let strength = 100; strength > 0; strength--) {
    // Include every slider position between solid and this candidate, and
    // every opaque state inside it (rows, selected/hover states and controls).
    const samples = [...states, ...behind.map(endpoint => mix(c.card, endpoint, strength / 100))].map(channels);
    const [low, high] = [Math.min, Math.max].map(extreme => '#' + [0, 1, 2].map(channel =>
      extreme(...samples.map(color => color[channel])).toString(16).padStart(2, '0')).join(''));
    if (!passes(p.text, low, high, 4.5)) continue;
    const adjust = (seed: string, minimum: number) => {
      const color = suggestColor(seed, [low, high], minimum);
      // A color between the endpoints can pass against both and still fail
      // against a color in the middle. The primary text already passes there.
      return color && passes(color, low, high, minimum) ? color : p.text;
    };
    const muted = adjust(c.muted, 4.5);
    const link = adjust(c.link, 4.5);
    const ring = adjust(c.ring ?? p.accent, 3);
    const field = adjust(c.field ?? p.text, 3);
    return { strength, muted, link, ring, field, soft: c.soft };
  }
}

export function checkReadability(theme: Theme, calm = false) {
  return modes.flatMap(mode => {
    const p = theme[mode];
    const { surfaces, accentHover, onAccent, muted, link, ring, field } = deriveColors(p, mode, calm);
    const checks = [
      { role: 'text', value: p.text, against: surfaces, minimum: 4.5, key: 'text' },
      { role: 'muted', value: muted, against: surfaces, minimum: 4.5, key: 'text' },
      { role: 'onAccent', value: onAccent, against: [p.accent, accentHover], minimum: 4.5, key: 'accent' },
      { role: 'link', value: link, against: surfaces, minimum: 4.5, key: 'accent' },
      { role: 'ring', value: ring, against: surfaces, minimum: 3, key: 'accent' },
      { role: 'field', value: field, against: surfaces, minimum: 3, key: 'text' },
    ] as const;
    return checks.filter(({ value, against, minimum }) =>
      !value || against.some(surface => contrast(value, surface) < minimum)
    ).map(({ role, key, against, minimum }) => ({
      mode, role, key, suggestion: suggestColor(p[key], against, minimum),
    }));
  });
}
