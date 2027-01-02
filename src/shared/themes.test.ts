import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  backdropPresetNames, backdropPresets, backdropSchema, matchBackdropPreset, scaleBackdrop,
} from './backdrop.ts';
import { builtInThemes, checkReadability, contrast, modes, pageGlow, renderColors, seeThroughColors, themeSchema,
  type Mode, type Palette, type Theme } from './themes.ts';
import { applyTheme } from '../window/apply-theme.ts';

function composite(front: string, back: string, coverage: number) {
  return '#' + [1, 3, 5].map(index => {
    const a = parseInt(front.slice(index, index + 2), 16);
    const b = parseInt(back.slice(index, index + 2), 16);
    return Math.round(a * coverage + b * (1 - coverage)).toString(16).padStart(2, '0');
  }).join('');
}

function checkGlass(theme: Theme, palette: Palette, mode: Mode, calm: boolean, overlaps: boolean) {
  const card = renderColors(palette, mode, calm);
  const glow = pageGlow(palette, theme.glow, [palette.text, card.muted, card.link]);
  const glass = seeThroughColors(palette, mode, calm, glow, theme.backdrop, overlaps);
  assert.ok(glass, `${theme.name} ${mode} supports see-through`);
  const paint = theme.backdrop?.layers.flatMap(layer => layer.colors) ?? [];
  const backdrop = overlaps ? ['#ffffff', '#000000'] : theme.backdrop
    ? paint.map(pixel => composite(pixel, palette.background, theme.backdrop!.strength / 100))
    : [composite(palette.glow, palette.background, glow / 100)];
  const roles = [[palette.text, 4.5], [glass.muted, 4.5], [glass.link, 4.5],
    [glass.ring, 3], [glass.field, 3]] as const;
  for (let slider = 0; slider <= 100; slider++) {
    const alpha: number = 1 - glass.strength * slider / 10000;
    const surfaces = [card.card, card.subtle, card.hover, card.soft,
      ...[palette.background, ...backdrop].map(pixel => composite(card.card, pixel, alpha))];
    for (const [ink, minimum] of roles) {
      for (const surface of surfaces) {
        assert.ok(contrast(ink, surface) >= minimum, `${theme.name} ${mode} ${ink} on ${surface} at ${slider}`);
      }
    }
  }
  return glass.strength;
}

it('keeps built-in palettes readable across the entire slider in both modes', () => {
  for (const { id, theme } of builtInThemes) {
    for (const mode of modes) {
      checkGlass(theme, theme[mode], mode, id === 'calm', false);
      checkGlass(theme, theme[mode], mode, id === 'calm', true);
    }
  }
});

it('limits opposite-brightness stripes at recipe strength in both modes', () => {
  const { theme } = builtInThemes[1];
  for (const mode of modes) {
    const colors = mode === 'dark' ? ['#ffffff', '#ffd700'] : ['#000000', '#101827'];
    const layers = [{ ...backdropPresets.waves.layers[0], colors }];
    const stronger = checkGlass({ ...theme, backdrop: { layers, strength: 100 } }, theme[mode], mode, false, false);
    const weaker = checkGlass({ ...theme, backdrop: { layers, strength: 60 } }, theme[mode], mode, false, false);
    assert.ok(stronger < weaker);
  }
});

describe('themes and backdrop', () => {
  it('keeps stored themes without frame or backdrop.react valid and unchanged', () => {
    const legacy = {
      version: 1,
      name: 'Saved Theme',
      light: { background: '#f6f7fb', card: '#ffffff', text: '#181b29', accent: '#4353c8', glow: '#6c47c2' },
      dark: { background: '#0e1018', card: '#161925', text: '#eef0f8', accent: '#8fa2ff', glow: '#b79cff' },
      headingFont: 'sans',
      textFont: 'sans',
      radius: 10,
      glow: 16,
      backdrop: {
        strength: 70,
        layers: [{
          shape: 'star', colors: ['#ffffff'], amount: 20, size: [2, 6], speed: 5, direction: 0,
          sway: 0, spin: 0, from: 'everywhere', life: [4, 8], fade: 'twinkle', grow: 0, blend: 'light',
        }],
      },
    };
    const parsed = themeSchema.parse(legacy);
    assert.deepEqual(parsed, legacy);
    assert.equal(parsed.frame, undefined);
    assert.equal(parsed.backdrop?.react, undefined);
  });

  it('enforces link, grid and field layer limits', () => {
    const linkLayer = { ...backdropPresets.network.layers[0], amount: 121 };
    assert.equal(backdropSchema.safeParse({ strength: 70, layers: [linkLayer] }).success, false);

    const badGrid = { ...backdropPresets.grid.layers[1], size: [2, 40] as [number, number] };
    assert.equal(backdropSchema.safeParse({ strength: 70, layers: [badGrid] }).success, false);

    const twoFields = [backdropPresets.grid.layers[1], backdropPresets.waves.layers[0]];
    assert.equal(backdropSchema.safeParse({ strength: 70, layers: twoFields }).success, false);
  });

  it('validates all presets and built-in themes and checks readability', () => {
    for (const name of backdropPresetNames) {
      assert.equal(backdropSchema.safeParse(backdropPresets[name]).success, true, `preset ${name}`);
    }
    for (const { id, theme } of builtInThemes) {
      assert.equal(themeSchema.safeParse(theme).success, true, `theme ${id}`);
      assert.deepEqual(checkReadability(theme, id === 'calm'), [], `readability ${id}`);
    }
  });

  it('matches new backdrop presets and preserves react when scaling', () => {
    assert.equal(matchBackdropPreset(backdropPresets.grid), 'grid');
    assert.equal(matchBackdropPreset(backdropPresets.network), 'network');

    const withReact = { ...backdropPresets.network, react: 'pull' as const };
    const scaled = scaleBackdrop(withReact, 1.5, 3, 60);
    assert.equal(scaled.react, 'pull');
    assert.equal(scaled.strength, 60);
    assert.ok(scaled.layers[0].amount <= 120);
  });

  it('keeps an existing theme backdrop opacity unchanged in light mode', () => {
    const ember = builtInThemes.find(({ id }) => id === 'ember')!.theme;
    const props = new Map<string, string>();
    const dataset: Record<string, string | undefined> = {};
    const prevDocument = globalThis.document;
    globalThis.document = {
      documentElement: {
        style: { setProperty: (name: string, value: string) => props.set(name, value) },
        dataset,
      },
    } as unknown as Document;
    try {
      applyTheme(ember, 'light', false);
      assert.equal(props.get('--backdrop-opacity'), String(ember.backdrop!.strength / 100));
    } finally {
      globalThis.document = prevDocument;
    }
  });
});
