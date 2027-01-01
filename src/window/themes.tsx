import { useEffect, useState, type CSSProperties } from 'react';
import {
  backdropPresetNames, backdropPresets, matchBackdropPreset, scaleBackdrop, type Backdrop,
} from '../shared/backdrop.ts';
import {
  activeTheme, builtInThemes, checkReadability, defaultThemes, fontNames, glowLimit, modes, radiusLimit,
  themeLimit, themeSchema, type Mode, type Palette, type Theme, type ThemeCollection,
} from '../shared/themes.ts';
import { themeText as t } from '../shared/theme-text.ts';
import { useUnsaved } from './unsaved.ts';

const paletteKeys = Object.keys(t.colors) as (keyof Palette)[];

function backdropPercent(current: number, base: number, min: number, max: number) {
  if (base <= 0) return 100;
  return Math.max(min, Math.min(max, Math.round((current / base) * 100)));
}

export function Themes({ token, value, change, preview, mode, disabled, permissionVersion }: {
  token: string;
  value: ThemeCollection;
  change: (next: ThemeCollection) => void;
  preview: (draft?: { theme: Theme; mode: Mode }) => void;
  mode: Mode;
  disabled: boolean;
  permissionVersion: number;
}) {
  const [draft, setDraft] = useState<{ id: string; theme: Theme; mode: Mode; customBackdrop?: Backdrop }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [canBuild, setCanBuild] = useState<boolean | null>(null);
  useUnsaved(!!draft);

  useEffect(() => {
    let live = true;
    void window.dashboard.listPermissions(token).then(result => {
      if (!live || !result.ok) return;
      setCanBuild(result.value.some(permission => permission.name === 'themes.build' && permission.granted));
    });
    return () => { live = false; };
  }, [token, permissionVersion]);

  const current = activeTheme(value);
  const owned = value.themes.some(({ id }) => id === current.id);
  const locked = disabled || busy;

  function update(next: typeof draft) {
    setDraft(next);
    const theme = next && themeSchema.safeParse({ ...next.theme, name: next.theme.name.trim() || current.theme.name });
    preview(next && theme?.success ? { theme: theme.data, mode: next.mode } : undefined);
  }

  async function save(next: ThemeCollection) {
    setBusy(true);
    setError(false);
    try {
      const result = await window.dashboard.saveThemes(token, next);
      if (result.ok) {
        change(next);
        update(undefined);
      } else setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const problems = draft ? checkReadability(draft.theme) : [];
  return <section aria-labelledby="themes-heading">
    <h2 id="themes-heading">{t.title}</h2>
    <div className="theme-actions">
      {[...builtInThemes, ...value.themes].map(({ id, theme }) =>
        <button type="button" key={id} aria-pressed={id === value.active} disabled={locked || !!draft}
          onClick={() => void save({ ...value, active: id })}>
          <span aria-hidden="true" className="theme-samples">
            {(['background', 'card', 'accent'] as const).map(key =>
              <span key={key} style={{ '--sample': theme[mode][key] } as CSSProperties} />)}
          </span>
          {theme.name}
        </button>)}
    </div>
    {!draft && <div className="theme-actions">
      <button type="button" disabled={locked || value.themes.length >= themeLimit} onClick={() =>
        update({
          id: crypto.randomUUID(),
          mode,
          theme: { ...current.theme, name: t.copyName(current.theme.name) },
          customBackdrop: matchBackdropPreset(current.theme.backdrop) === 'custom' ? current.theme.backdrop : undefined,
        })
      }>{t.copy}</button>
      {owned && <>
        <button type="button" disabled={locked} onClick={() => update({
          ...current,
          mode,
          customBackdrop: matchBackdropPreset(current.theme.backdrop) === 'custom' ? current.theme.backdrop : undefined,
        })}>{t.edit}</button>
        <button type="button" disabled={locked} onClick={() => {
          if (window.confirm(t.confirm(current.theme.name))) void save({
            active: defaultThemes.active, themes: value.themes.filter(({ id }) => id !== current.id),
          });
        }}>{t.remove}</button>
      </>}
      {value.themes.length >= themeLimit && <p>{t.limit}</p>}
    </div>}
    {!draft && <div className="theme-actions">
      <span>{t.askHint}</span>
      <button type="button" disabled={locked} onClick={() => {
        window.dispatchEvent(new CustomEvent('dashboard:ask-assistant', { detail: { text: t.askPrompt } }));
      }}>{t.askButton}</button>
    </div>}
    {!draft && canBuild === false && <p>{t.permissionNeeded}</p>}
    {draft && <form onSubmit={event => {
      event.preventDefault();
      const parsed = themeSchema.safeParse(draft.theme);
      if (!parsed.success || locked) return;
      const entry = { id: draft.id, theme: parsed.data };
      const themes = value.themes.some(({ id }) => id === entry.id)
        ? value.themes.map(existing => existing.id === entry.id ? entry : existing)
        : [...value.themes, entry];
      void save({ active: entry.id, themes });
    }}>
      <label>{t.name}<input required autoFocus maxLength={40} disabled={locked} value={draft.theme.name}
        onChange={event => update({ ...draft, theme: { ...draft.theme, name: event.target.value } })} /></label>
      <label>{t.editColors}<select disabled={locked} value={draft.mode} onChange={event => {
        const mode = modes.find(option => option === event.target.value);
        if (mode) update({ ...draft, mode });
      }}>{modes.map(mode => <option key={mode} value={mode}>{t.modes[mode]}</option>)}</select></label>
      <div className="theme-actions">
        {paletteKeys.map(key => <label key={key}>{t.colors[key]} <input type="color" disabled={locked}
          value={draft.theme[draft.mode][key]} onChange={event => update({
            ...draft, theme: { ...draft.theme, [draft.mode]: { ...draft.theme[draft.mode], [key]: event.target.value } },
          })} /></label>)}
      </div>
      {(['headingFont', 'textFont'] as const).map(key => <label key={key}>{t[key]}
        <select disabled={locked} value={draft.theme[key]} onChange={event => {
          const font = fontNames.find(option => option === event.target.value);
          if (font) update({ ...draft, theme: { ...draft.theme, [key]: font } });
        }}>{fontNames.map(font => <option key={font} value={font}>{t.fonts[font]}</option>)}</select>
      </label>)}
      {(['radius', 'glow'] as const).map(key => <label key={key}>{t[key]} {draft.theme[key]}
        <input type="range" disabled={locked} min={0} max={key === 'radius' ? radiusLimit : glowLimit}
          value={draft.theme[key]} onChange={event =>
            update({ ...draft, theme: { ...draft.theme, [key]: event.target.valueAsNumber } })
          } />
      </label>)}
      {(() => {
        const choice = matchBackdropPreset(draft.theme.backdrop);
        const base = choice !== 'none' && choice !== 'custom' ? backdropPresets[choice] : draft.customBackdrop;
        const currentBackdrop = draft.theme.backdrop;
        const speedPct = currentBackdrop && base
          ? backdropPercent(currentBackdrop.layers[0].speed, base.layers[0].speed, 25, 200)
          : 100;
        const amountPct = currentBackdrop && base
          ? backdropPercent(currentBackdrop.layers[0].amount, base.layers[0].amount, 25, 150)
          : 100;
        return <>
          <label>{t.backdrop}
            <select disabled={locked} value={choice} onChange={event => {
              const nextChoice = event.target.value;
              if (nextChoice === 'none') {
                const { backdrop: _, ...rest } = draft.theme;
                update({ ...draft, theme: rest });
                return;
              }
              const presetName = backdropPresetNames.find(name => name === nextChoice);
              if (presetName) {
                update({ ...draft, theme: { ...draft.theme, backdrop: backdropPresets[presetName] } });
              }
            }}>
              <option value="none">{t.backdrops.none}</option>
              {backdropPresetNames.map(name => <option key={name} value={name}>{t.backdrops[name]}</option>)}
              {choice === 'custom' && <option value="custom">{t.backdrops.custom}</option>}
            </select>
          </label>
          {currentBackdrop && <>
            <label>{t.backdropStrength} {Math.round(currentBackdrop.strength)}
              <input type="range" disabled={locked} min={0} max={100}
                value={Math.round(currentBackdrop.strength)} onChange={event => update({
                  ...draft,
                  theme: { ...draft.theme, backdrop: { ...currentBackdrop, strength: event.target.valueAsNumber } },
                })} />
            </label>
            {base && <>
              <label>{t.backdropSpeed} {speedPct}%
                <input type="range" disabled={locked} min={25} max={200} value={speedPct}
                  onChange={event => update({
                    ...draft,
                    theme: {
                      ...draft.theme,
                      backdrop: scaleBackdrop(base, event.target.valueAsNumber / 100, amountPct / 100, currentBackdrop.strength),
                    },
                  })} />
              </label>
              <label>{t.backdropAmount} {amountPct}%
                <input type="range" disabled={locked} min={25} max={150} value={amountPct}
                  onChange={event => update({
                    ...draft,
                    theme: {
                      ...draft.theme,
                      backdrop: scaleBackdrop(base, speedPct / 100, event.target.valueAsNumber / 100, currentBackdrop.strength),
                    },
                  })} />
              </label>
            </>}
          </>}
        </>;
      })()}
      <div aria-live="polite">
        {problems.length > 0 && <ul>{problems.map(({ mode, role, key, suggestion }) =>
          <li key={mode + role}>{t.problem(t.modes[mode], t.roles[role])}{' '}
            {suggestion && suggestion !== draft.theme[mode][key]
              ? <button type="button" disabled={locked} onClick={() => update({
                ...draft, mode, theme: { ...draft.theme, [mode]: { ...draft.theme[mode], [key]: suggestion } },
              })}>{t.fix}</button>
              : t.changeSurfaces}</li>)}</ul>}
      </div>
      <div className="theme-actions">
        <button className="button-primary" disabled={locked || !draft.theme.name.trim()}>{t.save}</button>
        <button type="button" disabled={locked} onClick={() => update(undefined)}>{t.cancel}</button>
      </div>
    </form>}
    {error && <p role="alert">{t.error}</p>}
  </section>;
}
