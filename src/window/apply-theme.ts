import { renderColors, fontStacks, pageGlow, seeThroughColors, suggestColor, themeSchema, type Mode, type Theme } from '../shared/themes.ts';
import { calmTokens } from './calm-tokens.ts';

export function applyTheme(input: Theme, mode: Mode, calm: boolean) {
  const { data: theme } = themeSchema.safeParse(input);
  if (!theme) return;
  const p = theme[mode];
  const dark = mode === 'dark';
  const c = renderColors(p, mode, calm);
  const tint = (color: string, opacity: number) =>
    `color-mix(in srgb, ${color} ${opacity}%, transparent)`;
  const field = c.field ?? suggestColor(p.text, [c.card], 3)!;
  const ring = c.ring ?? '#000000';
  const glow = tint(p.glow, theme.glow);
  const danger = dark ? '#f28b96' : '#b42334';
  const dangerHover = dark ? '#f7a6af' : '#941b29';
  const decorations = {
    '--surface-canvas': p.background,
    '--surface-card': c.card,
    '--surface-subtle': c.subtle,
    '--surface-hover': c.hover,
    '--surface-backdrop': tint('#000000', 55),
    '--text-primary': p.text,
    '--text-secondary': c.muted,
    '--text-on-accent': c.onAccent,
    '--text-on-danger': dark ? '#0e1018' : '#ffffff',
    '--border-subtle': tint(p.text, 8),
    '--border-default': tint(p.text, 14),
    '--border-strong': tint(p.text, 24),
    '--accent': p.accent,
    '--accent-hover': c.accentHover,
    '--accent-violet': p.glow,
    '--accent-soft': c.soft,
    '--accent-glow': glow,
    '--danger': danger,
    '--danger-hover': dangerHover,
    '--danger-soft': tint(danger, 12),
    '--shadow-sm': `0 1px 2px ${tint('#000000', dark ? 28 : 5)}`,
    '--shadow-md': `0 4px 16px ${tint('#000000', dark ? 34 : 8)}`,
    '--shadow-lg': `0 12px 32px ${tint('#000000', dark ? 48 : 14)}`,
    '--shadow-ring': `0 8px 28px ${glow}`,
    '--welcome-bg': p.background,
    '--welcome-bg-accent': `radial-gradient(circle at 50% 42%, ${glow}, transparent 70%)`,
    '--welcome-fg': p.text,
    '--welcome-skip-fg': suggestColor(p.text, [c.card, c.hover]) ?? c.muted,
    '--welcome-skip-bg': c.card,
    '--welcome-skip-bg-hover': c.hover,
    '--welcome-skip-border': field,
    '--welcome-focus': ring,
    '--welcome-ring-a': p.accent,
    '--welcome-ring-b': p.glow,
    '--welcome-ring-c': p.accent,
    '--welcome-ring-track': tint(p.text, 10),
    '--welcome-glow': glow,
  };
  const hasBackdrop = !!theme.backdrop && theme.backdrop.strength > 0;
  const frame = theme.frame ?? 'soft';
  const tokens = {
    ...decorations,
    ...(calm ? calmTokens[mode] : {}),
    '--theme-scheme': mode,
    '--theme-radius': `${theme.radius}px`,
    '--font-sans': fontStacks[theme.textFont],
    '--font-heading': fontStacks[theme.headingFont],
    '--page-glow': hasBackdrop ? 'transparent' : tint(p.glow, pageGlow(p, theme.glow, [p.text, c.muted, c.link])),
    '--backdrop-opacity': hasBackdrop ? String(theme.backdrop!.strength / 100) : '0',
    '--heading-weight': theme.headingFont === 'elegant' ? '400' : '600',
    '--heading-scale': theme.headingFont === 'elegant' ? '1.15' : '1',
    '--heading-spacing': frame === 'tech' ? '0.06em' : (theme.headingFont === 'elegant' ? '0' : '-0.015em'),
    '--theme-link': c.link,
    '--field-border': field,
    '--focus-ring-color': ring,
    '--solid-muted': calm ? calmTokens[mode]['--text-secondary'] : c.muted,
    '--solid-link': c.link,
    '--solid-field': field,
    '--solid-ring': ring,
    '--solid-soft': calm ? calmTokens[mode]['--accent-soft'] : c.soft,
    '--welcome-font': calm ? "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" : fontStacks[theme.textFont],
  };
  for (const [name, value] of Object.entries(tokens)) {
    document.documentElement.style.setProperty(name, value);
  }
  document.documentElement.dataset.frame = frame;
  if (hasBackdrop) document.documentElement.dataset.backdrop = 'true';
  else delete document.documentElement.dataset.backdrop;
  return calm ? calmTokens[mode]['--text-primary'] : p.text;
}

export function glassTokens(theme: Theme, mode: Mode, calm: boolean) {
  const palette = theme[mode];
  const colors = renderColors(palette, mode, calm);
  const glow = pageGlow(palette, theme.glow, [palette.text, colors.muted, colors.link]);
  return {
    panel: seeThroughColors(palette, mode, calm, glow, theme.backdrop),
    widget: seeThroughColors(palette, mode, calm, glow, theme.backdrop, true),
  };
}
