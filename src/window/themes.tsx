import { useEffect, useState, type CSSProperties } from 'react';
import {
  backdropPresetNames, backdropPresets, backdropReacts, matchBackdropPreset, scaleBackdrop, type Backdrop,
} from '../shared/backdrop.ts';
import {
  activeTheme, builtInThemes, checkReadability, defaultThemes, fontNames, glowLimit, modes, radiusLimit,
  themeFrames, themeLimit, themeSchema, type Mode, type Palette, type Theme, type ThemeCollection,
} from '../shared/themes.ts';
import { themeText as t } from '../shared/theme-text.ts';
import { useUnsaved } from './unsaved.ts';

const paletteKeys = Object.keys(t.colors) as (keyof Palette)[];

export function Themes({ token, value, change, preview, mode, disabled, permissionVersion }: {
  token: string;
  value: ThemeCollection;
  change: (next: ThemeCollection) => void;
  preview: (draft?: { theme: Theme; mode: Mode }) => void;
  mode: Mode;
  disabled: boolean;
  permissionVersion: number;
}) {
  const [draft, setDraft] = useState<{
    id: string;
    theme: Theme;
    mode: Mode;
    backdropBase?: Backdrop;
    speedPct: number;
    amountPct: number;
  }>();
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
          backdropBase: current.theme.backdrop,
          speedPct: 100,
          amountPct: 100,
        })
      }>{t.copy}</button>
      {owned && <>
        <button type="button" disabled={locked} onClick={() => update({
          ...current,
          mode,
          backdropBase: current.theme.backdrop,
          speedPct: 100,
          amountPct: 100,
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
      <label>{t.frame}
        <select disabled={locked} value={draft.theme.frame ?? 'soft'} onChange={event => {
          const frame = themeFrames.find(option => option === event.target.value);
          if (frame) update({ ...draft, theme: { ...draft.theme, frame } });
        }}>{themeFrames.map(frame => <option key={frame} value={frame}>{t.frames[frame]}</option>)}</select>
      </label>
      {(() => {
        const choice = matchBackdropPreset(draft.theme.backdrop);
        const currentBackdrop = draft.theme.backdrop;
        const base = draft.backdropBase ?? currentBackdrop;
        return <>
          <label>{t.backdrop}
            <select disabled={locked} value={choice} onChange={event => {
              const nextChoice = event.target.value;
              if (nextChoice === 'none') {
                const { backdrop: _, ...rest } = draft.theme;
                update({ ...draft, theme: rest, backdropBase: undefined, speedPct: 100, amountPct: 100 });
                return;
              }
              const presetName = backdropPresetNames.find(name => name === nextChoice);
              if (presetName) {
                const nextBackdrop = backdropPresets[presetName];
                update({
                  ...draft,
                  theme: { ...draft.theme, backdrop: nextBackdrop },
                  backdropBase: nextBackdrop,
                  speedPct: 100,
                  amountPct: 100,
                });
              }
            }}>
              <option value="none">{t.backdrops.none}</option>
              {backdropPresetNames.map(name => <option key={name} value={name}>{t.backdrops[name]}</option>)}
              {choice === 'custom' && <option value="custom">{t.backdrops.custom}</option>}
            </select>
          </label>
          {currentBackdrop && base && <>
            <label>{t.backdropStrength} {Math.round(currentBackdrop.strength)}
              <input type="range" disabled={locked} min={0} max={100}
                value={Math.round(currentBackdrop.strength)} onChange={event => update({
                  ...draft,
                  theme: { ...draft.theme, backdrop: { ...currentBackdrop, strength: event.target.valueAsNumber } },
                })} />
            </label>
            <label>{t.backdropSpeed} {draft.speedPct}%
              <input type="range" disabled={locked} min={25} max={200} value={draft.speedPct}
                onChange={event => {
                  const speedPct = event.target.valueAsNumber;
                  update({
                    ...draft,
                    speedPct,
                    theme: {
                      ...draft.theme,
                      backdrop: scaleBackdrop(base, speedPct / 100, draft.amountPct / 100, currentBackdrop.strength),
                    },
                  });
                }} />
            </label>
            <label>{t.backdropAmount} {draft.amountPct}%
              <input type="range" disabled={locked} min={25} max={150} value={draft.amountPct}
                onChange={event => {
                  const amountPct = event.target.valueAsNumber;
                  update({
                    ...draft,
                    amountPct,
                    theme: {
                      ...draft.theme,
                      backdrop: scaleBackdrop(base, draft.speedPct / 100, amountPct / 100, currentBackdrop.strength),
                    },
                  });
                }} />
            </label>
            <label>{t.backdropReact}
              <select disabled={locked} value={currentBackdrop.react ?? 'none'} onChange={event => {
                const react = backdropReacts.find(option => option === event.target.value);
                if (!react) return;
                const nextBase = { ...base, react };
                update({
                  ...draft,
                  backdropBase: nextBase,
                  theme: { ...draft.theme, backdrop: { ...currentBackdrop, react } },
                });
              }}>{backdropReacts.map(react => <option key={react} value={react}>{t.reacts[react]}</option>)}</select>
            </label>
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
