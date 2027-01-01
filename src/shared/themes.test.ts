import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  backdropPresetNames, backdropPresets, backdropSchema, matchBackdropPreset, scaleBackdrop,
} from './backdrop.ts';
import { builtInThemes, checkReadability, themeSchema } from './themes.ts';
import { applyTheme } from '../window/apply-theme.ts';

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
