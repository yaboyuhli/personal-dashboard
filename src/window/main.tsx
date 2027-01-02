import { WordApprovalDetails, WordSourcePreview } from './word-sources.tsx';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { modules } from '../generated/window.ts';
import type { ActiveProfile, CallResult, PendingApproval, Permission, ProfileList } from '../shared/bridge.ts';
import type { UpdateStatus } from '../shared/updates.ts';
import { appearances, defaultPreferences, motions, seeThroughPlaces, type ProfilePreferences } from '../shared/profile-preferences.ts';
import type { IconName } from '../shared/icons.ts';
import { leaveText } from '../shared/leave-text.ts';
import en from './en.ts';
import { About, type UpdateControls } from './about.tsx';
import aboutText from './about-text.ts';
import { Calendar } from './calendar.tsx';
import calendarText from './calendar-text.ts';
import { ChatPanel, useWorkspaceSize } from './chat.tsx';
import chatText from './chat-text.ts';
import { DueList, DueMessage, useDue } from './due.tsx';
import { Home } from './home.tsx';
import { Icon } from './icons.tsx';
import { MenuBar } from './menubar.tsx';
import { Search } from './search.tsx';
import { openDialogFromTrigger } from './useGlide.ts';
import { UnsavedContext } from './unsaved.ts';
import { Welcome } from './welcome.tsx';
import { WelcomeSettingsSection } from './welcome-settings.tsx';
import { defaultWelcome, type WelcomeSettings } from '../shared/welcome-day.ts';
import { activeTheme, defaultThemes, modes, themeCollectionSchema, themeLimit, themeSchema, type Mode, type Theme } from '../shared/themes.ts';
import { assistantSchema, defaultAssistant, type AssistantSettings } from '../shared/assistant.ts';
import { AssistantSettingsSection } from './assistant-settings.tsx';
import assistantText from './assistant-text.ts';
import { applyTheme, glassTokens } from './apply-theme.ts';
import { BackdropCanvas } from './backdrop.tsx';
import { Themes } from './themes.tsx';
import { themeText } from '../shared/theme-text.ts';
import './fonts.css';
import './theme.css';
import './shell.css';
import './motion.css';

document.title = en.title;
document.documentElement.dataset.motion = 'calm';
document.documentElement.dataset.platform = /Mac/i.test(navigator.platform) ? 'mac' : 'other';

const startPages = [
  { id: 'home', label: en.home },
  ...modules.filter(({ Page }) => Page)
    .map(({ manifest }) => ({ id: 'module:' + manifest.id, label: manifest.translations.en.navigation })),
];
const narrowWorkspace = window.matchMedia('(width < 60rem)');
const subscribeNarrow = (change: () => void) => {
  narrowWorkspace.addEventListener('change', change);
  return () => narrowWorkspace.removeEventListener('change', change);
};
const isNarrow = () => narrowWorkspace.matches;

const systemScheme = window.matchMedia('(prefers-color-scheme: dark)');
const forcedColors = window.matchMedia('(forced-colors: active)');

function resolveTitleBarSymbol(fallback?: string): string | undefined {
  if (!forcedColors.matches) return fallback;
  const match = getComputedStyle(document.body).color.match(/\d+/g);
  if (!match || match.length < 3) return fallback;
  return '#' + match.slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('');
}

function PreferenceFields({ value, change, disabled, preview }: {
  value: ProfilePreferences;
  change: (next: ProfilePreferences) => void;
  disabled: boolean;
  preview?: 'light' | 'dark';
}) {
  return <>
    <label>{en.appearance}
      <select value={value.appearance} disabled={disabled} data-preview={preview}
        onChange={event => {
          const appearance = appearances.find(option => option === event.target.value);
          if (appearance) change({ ...value, appearance });
        }}>
        {appearances.map(option => <option key={option} value={option}>{en.appearances[option]}</option>)}
      </select>
    </label>
    <label>{en.motion}
      <select value={value.motion} disabled={disabled}
        onChange={event => {
          const motion = motions.find(option => option === event.target.value);
          if (motion) change({ ...value, motion });
        }}>
        {motions.map(option => <option key={option} value={option}>{en.motions[option]}</option>)}
      </select>
    </label>
    <label>{en.startPage}
      <select value={value.startPage} disabled={disabled}
        onChange={event => change({ ...value, startPage: event.target.value })}>
        {!startPages.some(({ id }) => id === value.startPage) &&
          <option value={value.startPage} disabled>{en.unavailableStartPage}</option>}
        {startPages.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
  </>;
}

function ApprovalDialog({ approval, decide }: {
  approval: PendingApproval;
  decide: (approve: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const refuse = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    refuse.current?.focus();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} data-immediate="true" aria-labelledby="approval-heading" onCancel={event => {
      event.preventDefault();
      decide(false);
    }}>
      <h2 id="approval-heading">{en.approval}</h2>
      <p>{approval.label}</p>
      <p>{en.risk} · {en.risks[approval.risk]}</p>
      {approval.operation === 'words.try' || approval.operation === 'words.draft'
        ? <WordApprovalDetails operation={approval.operation} input={approval.input} />
        : <pre tabIndex={0}>{JSON.stringify(approval.input, null, 2)}</pre>}
      <button ref={refuse} onClick={() => decide(false)}>{en.refuse}</button>{' '}
      <button className="button-primary" onClick={() => decide(true)}>{en.approve}</button>
    </dialog>
  );
}

function Permissions({ token, onChange }: { token: string; onChange: () => void }) {
  const bridge = window.dashboard;
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void bridge.listPermissions(token).then(result => {
      if (!live) return;
      if (result.ok) setPermissions(result.value);
      else setError(en.permissionError);
    });
    return () => {
      live = false;
    };
  }, [bridge, token]);

  async function grant(name: string, granted: boolean) {
    setSaving(true);
    setError('');
    const result = await bridge.setPermission(token, name, granted);
    if (result.ok) {
      setPermissions(previous => previous.map(permission =>
        permission.name === name ? { ...permission, granted } : permission));
      onChange();
    } else {
      setError(en.permissionError);
    }
    setSaving(false);
  }

  return (
    <section aria-labelledby="permissions-heading">
      <h2 id="permissions-heading">{en.permissions}</h2>
      <ul className="checkbox-list">{permissions.map(({ name, label, granted }) => (
        <li key={name}>
          <label>
            <input type="checkbox" checked={granted} disabled={saving}
              onChange={event => void grant(name, event.target.checked)} /> {label}
          </label>
        </li>
      ))}</ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Approvals({ token, paused }: { token: string; paused: boolean }) {
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [error, setError] = useState('');
  const deciding = useRef(false);

  useEffect(() => {
    let version = 0;
    async function refresh() {
      const request = ++version;
      const result = await window.dashboard.pendingApproval(token);
      if (request === version && result.ok) setApproval(result.value);
    }
    const unsubscribe = window.dashboard.onApprovalChanged(() => void refresh());
    void refresh();
    return () => { version++; unsubscribe(); };
  }, [token]);

  async function decide(id: string, approve: boolean) {
    if (deciding.current) return;
    deciding.current = true;
    setError('');
    const result = await window.dashboard.decideApproval(token, id, approve);
    deciding.current = false;
    if (!result.ok) setError(en.approvalError);
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!paused && approval && <ApprovalDialog key={approval.id} approval={approval}
        decide={approve => void decide(approval.id, approve)} />}
    </>
  );
}

function LeaveDialog({ decide }: { decide: (leave: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    openDialogFromTrigger(dialog.current);
    stay.current?.focus();
  }, []);

  function finish(leave: boolean) {
    dialog.current?.close();
    decide(leave);
  }

  return (
    <dialog ref={dialog} aria-labelledby="leave-heading" onCancel={event => {
      event.preventDefault();
      finish(false);
    }}>
      <h2 id="leave-heading">{leaveText.question}</h2>
      <button ref={stay} onClick={() => finish(false)}>{leaveText.stay}</button>{' '}
      <button className="button-danger" onClick={() => finish(true)}>{leaveText.leave}</button>
    </dialog>
  );
}

const liveWidgetHooks = modules.flatMap(({ manifest, useWidgets }) =>
  useWidgets ? [{ moduleId: manifest.id, useWidgets }] : []);

function DashboardHome({ token, name, due }: { token: string; name: string; due: ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  const liveResults = liveWidgetHooks.map(({ moduleId, useWidgets }) => ({ moduleId, ...useWidgets(token) }));
  const widgetsReady = liveResults.every(result => result.status === 'ready');
  const widgetsFailed = liveResults.some(result => result.status === 'error');
  const readyLiveModules = liveResults.filter(result => result.status === 'ready').map(result => result.moduleId);
  const liveWidgets = liveResults.flatMap(result => result.widgets);
  const retryWidgets = () => {
    for (const result of liveResults) {
      if (result.status === 'error') result.retry?.();
    }
  };
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(update, 60_000 - date.getTime() % 60_000);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return <Home token={token} name={name} now={now} due={due} widgetsReady={widgetsReady}
    widgetsFailed={widgetsFailed} onRetryWidgets={retryWidgets} readyLiveModules={readyLiveModules} widgets={[
    ...modules.flatMap(({ manifest, widgets }) =>
      widgets.map(({ id, titleKey, size, Widget }) => ({
        id, title: manifest.translations.en[titleKey], size, content: <Widget key={id} token={token} />,
      })),
    ),
    ...liveWidgets.map(({ id, title, size, card, titleDefault, Widget }) => ({
      id, title, size, card, titleDefault, content: <Widget key={id} token={token} />,
    })),
  ]} />;
}

type ProfileControls = {
  resolveAppearance: (appearance: ProfilePreferences['appearance']) => 'light' | 'dark';
  forced: boolean;
  list: ProfileList | null;
  busy: boolean;
  error: string;
  activate: (action: () => Promise<CallResult<ActiveProfile>>) => Promise<void>;
};
type Guard = (action: () => void) => void;

function ProfilePicker({ list, busy, error, activate, guard, resolveAppearance, previewAppearance }: ProfileControls & { guard: Guard; previewAppearance: (mode?: Mode) => void }) {
  const [name, setName] = useState('');
  const [setup, setSetup] = useState(defaultPreferences);
  const [preview, setPreview] = useState(false);
  useLayoutEffect(() => {
    previewAppearance(preview ? resolveAppearance(setup.appearance) : undefined);
  }, [preview, setup.appearance, resolveAppearance, previewAppearance]);
  const active = list?.active;
  const bridge = window.dashboard;

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    guard(() => void activate(() => bridge.createProfile(active?.token ?? null, name, setup)));
  }

  return (
    <section aria-labelledby="profiles-heading">
      <h2 id="profiles-heading">{active ? en.profiles : list?.profiles.length ? en.choose : en.first}</h2>
      {!!list?.profiles.length && (
        <ul className="plain-list">
          {list.profiles.map(profile => (
            <li key={profile.id}>
              <button type="button" disabled={busy || profile.name === null || active?.id === profile.id}
                aria-current={active?.id === profile.id ? 'true' : undefined}
                onClick={() => guard(() => void activate(() => bridge.switchProfile(active?.token ?? null, profile.id)))}>
                {profile.name ?? en.unavailable}
              </button>
            </li>
          ))}
        </ul>
      )}
      {list?.profiles.length === 0 && <p>{en.firstSetup}</p>}
      {list && <form onSubmit={create} onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPreview(false);
      }} aria-labelledby={active ? 'new-profile-heading' : undefined}>
        {active && <h3 id="new-profile-heading">{en.newProfile}</h3>}
        <label>{en.name} <input required maxLength={60} disabled={busy} value={name}
          onChange={event => setName(event.target.value)} /></label>
        <PreferenceFields value={setup} disabled={busy}
          preview={preview ? resolveAppearance(setup.appearance) : undefined}
          change={next => {
            if (next.appearance !== setup.appearance) setPreview(true);
            setSetup(next);
          }} />
        <button className="button-primary" disabled={busy}>{en.add}</button>
      </form>}
      {busy && <p role="status">{en.loading}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Workspace({ token, name, controls, updates }: {
  token: string;
  name: string;
  controls: ProfileControls;
  updates: UpdateControls;
}) {
  const [selected, select] = useState('home');
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [seeThroughPreview, setSeeThroughPreview] = useState<number>();
  const savedPreferences = useRef(defaultPreferences);
  const preferenceRequest = useRef(0);
  const preferenceQueue = useRef(Promise.resolve());
  const [assistant, setAssistant] = useState<AssistantSettings>(defaultAssistant);
  const [assistantReadError, setAssistantReadError] = useState(false);
  const [themes, setThemes] = useState(defaultThemes);
  const [themeReadError, setThemeReadError] = useState(false);
  const [editorVisit, setEditorVisit] = useState(0);
  const [draft, setDraft] = useState<{ theme: Theme; mode: Mode }>();
  const [assistantDraft, setAssistantDraft] = useState<Theme | null>(null);
  const [draftMode, setDraftMode] = useState<Mode>();
  const [draftMessage, setDraftMessage] = useState('');
  const [decidingDraft, setDecidingDraft] = useState(false);
  const draftReadVersion = useRef(0);
  const shownDraft = useRef({ text: '', version: 0 });
  const [setupMode, setSetupMode] = useState<Mode>();
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [target, setTarget] = useState<{ itemId?: string; initialDue?: string; visit: number }>();
  const due = useDue(token);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLarge, setChatLarge] = useState(false);
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
  const workspaceContent = useRef<HTMLDivElement>(null);
  const workspaceSize = useWorkspaceSize(workspaceContent);
  const shortBottom = preferences.assistantPlace === 'bottom' && workspaceSize.height < 400;
  const automaticChatCover = narrow || shortBottom;
  const chatCoversPage = chatOpen && (automaticChatCover || chatLarge);
  const automaticChatCoverRef = useRef(automaticChatCover);
  useLayoutEffect(() => {
    automaticChatCoverRef.current = automaticChatCover;
  }, [automaticChatCover]);
  const [permissionVersion, setPermissionVersion] = useState(0);
  const chatButton = useRef<HTMLButtonElement>(null);
  const [searching, setSearching] = useState(false);
  const [searchHasQuery, setSearchHasQuery] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const beforeSearchFocus = useRef<HTMLElement | null>(null);
  const restoreSearchFocus = useRef(false);
  const [welcomeWordIndex, setWelcomeWordIndex] = useState(0);
  const [welcomeSettings, setWelcomeSettings] = useState<WelcomeSettings>(defaultWelcome);
  const [focusWelcomeWords, setFocusWelcomeWords] = useState(false);
  const [welcome, setWelcome] = useState<'loading' | 'show' | 'done'>('loading');
  const [pending, setPending] = useState<(() => void) | null>(null);
  const pageDirty = useRef(false);
  const dirtySources = useRef(new Set<string>());
  const chatDirty = useRef(false);
  const main = useRef<HTMLElement>(null);
  const aboutHeading = useRef<HTMLHeadingElement>(null);
  const focusAbout = useRef(false);
  const Page = modules.find(({ manifest }) => 'module:' + manifest.id === selected)?.Page;
  const syncUnsaved = useCallback(() => {
    void window.dashboard.setUnsaved(token, pageDirty.current || chatDirty.current);
  }, [token]);
  const report = useCallback((source: string, dirty: boolean) => {
    if (dirty) dirtySources.current.add(source);
    else dirtySources.current.delete(source);
    const value = dirtySources.current.size > 0;
    if (pageDirty.current === value) return;
    pageDirty.current = value;
    syncUnsaved();
  }, [syncUnsaved]);
  const reportChatDirty = useCallback((value: boolean) => {
    if (chatDirty.current === value) return;
    chatDirty.current = value;
    syncUnsaved();
  }, [syncUnsaved]);

  const closeDraft = useCallback(() => {
    shownDraft.current = { text: '', version: 0 };
    setAssistantDraft(null);
    setDraftMode(undefined);
    setDraftMessage('');
  }, []);

  const readDraft = useCallback(async () => {
    const request = ++draftReadVersion.current;
    const result = await window.dashboard.readThemeDraft(token);
    if (request !== draftReadVersion.current || !result.ok) return undefined;
    if (result.value === null) {
      closeDraft();
      return null;
    }
    const parsed = themeSchema.safeParse(result.value);
    if (!parsed.success) return undefined;
    const text = JSON.stringify(parsed.data);
    if (shownDraft.current.text !== text) {
      shownDraft.current = { text, version: shownDraft.current.version + 1 };
      setAssistantDraft(parsed.data);
      setDraftMessage('');
    }
    return parsed.data;
  }, [closeDraft, token]);

  useEffect(() => {
    let active = true;
    const bridge = window.dashboard;
    void Promise.all([
      bridge.readPreferences(token),
      bridge.welcome(token),
      bridge.readThemes(token),
      bridge.readAssistant(token),
      bridge.readWelcomeSettings(token),
    ]).then(([stored, result, collection, storedAssistant, storedWelcome]) => {
      if (!active) return;
      if (stored.ok) {
        savedPreferences.current = stored.value;
        setPreferences(stored.value);
        select(startPages.some(({ id }) => id === stored.value.startPage) ? stored.value.startPage : 'home');
      } else {
        setPreferenceError(en.preferenceReadError);
      }
      const checked = collection.ok && themeCollectionSchema.safeParse(collection.value);
      if (checked && checked.success) setThemes(checked.data);
      else setThemeReadError(true);
      const checkedAssistant = storedAssistant.ok && assistantSchema.safeParse(storedAssistant.value);
      if (checkedAssistant && checkedAssistant.success) setAssistant(checkedAssistant.data);
      else setAssistantReadError(true);
      const settings = storedWelcome.ok ? storedWelcome.value : defaultWelcome;
      setWelcomeSettings(settings);
      setWelcomeWordIndex(result.ok ? result.value.wordIndex : 0);
      setWelcome(result.ok ? (result.value.show ? 'show' : 'done') : settings.mode === 'every start' ? 'show' : 'done');
    });
    void readDraft();
    const unsubscribe = bridge.onDataChanged(moduleId => {
      if (moduleId === 'themes') void readDraft();
    });
    return () => {
      active = false;
      draftReadVersion.current++;
      unsubscribe();
    };
  }, [token, readDraft]);

  const mode = controls.resolveAppearance(preferences.appearance);
  const chosenTheme = activeTheme(themes);
  const editorPreview = selected === 'settings' ? draft : undefined;
  const activeAssistantDraft = !editorPreview ? assistantDraft : null;
  const shownTheme = editorPreview?.theme ?? activeAssistantDraft ?? chosenTheme.theme;
  const shownMode = editorPreview?.mode
    ?? (selected === 'settings' ? setupMode : undefined)
    ?? (activeAssistantDraft ? draftMode : undefined)
    ?? mode;
  const seeThrough = seeThroughPreview ?? preferences.seeThrough ?? 0;
  const glassEnabled = seeThrough > 0 && !editorPreview && !activeAssistantDraft && welcome === 'done';
  const glass = useMemo(() => glassEnabled
    ? glassTokens(shownTheme, shownMode, chosenTheme.id === 'calm')
    : undefined, [chosenTheme.id, glassEnabled, shownTheme, shownMode]);
  const glassPlaces = preferences.seeThroughPlaces ?? seeThroughPlaces;

  useLayoutEffect(() => {
    const root = document.documentElement;
    for (const place of seeThroughPlaces) {
      const colors = place === 'widgets' ? glass?.widget : glass?.panel;
      root.toggleAttribute(`data-glass-${place}`, !!colors && glassPlaces.includes(place));
    }
    for (const kind of ['panel', 'widget'] as const) {
      const colors = glass?.[kind];
      if (!colors) continue;
      root.style.setProperty(`--glass-${kind}-opacity`, `${100 - colors.strength * seeThrough / 100}%`);
      for (const role of ['muted', 'link', 'field', 'ring', 'soft'] as const) {
        root.style.setProperty(`--glass-${kind}-${role}`, colors[role]);
      }
    }
    return () => {
      for (const place of seeThroughPlaces) root.removeAttribute(`data-glass-${place}`);
    };
  }, [glass, glassPlaces, seeThrough]);

  useLayoutEffect(() => {
    document.documentElement.dataset.motion = preferences.motion;
  }, [preferences.motion]);

  useLayoutEffect(() => {
    if (welcome === 'loading') return;
    const themeSymbol = applyTheme(shownTheme, shownMode, !editorPreview && !activeAssistantDraft && chosenTheme.id === 'calm');
    const symbolColor = resolveTitleBarSymbol(themeSymbol);
    if (symbolColor) void window.dashboard.setTitleBarColor(symbolColor);
  }, [activeAssistantDraft, chosenTheme.id, controls.forced, editorPreview, shownMode, shownTheme, welcome]);

  async function decideDraft(keep: boolean) {
    if (!activeAssistantDraft || decidingDraft) return;
    const seen = activeAssistantDraft;
    setDecidingDraft(true);
    setDraftMessage('');
    const result = await window.dashboard.decideThemeDraft(token, seen, keep);
    if (result.ok) {
      const checked = themeCollectionSchema.safeParse(result.value);
      if (checked.success) setThemes(checked.data);
      draftReadVersion.current++;
      closeDraft();
      setDecidingDraft(false);
      void readDraft();
      return;
    }
    const latest = await readDraft();
    if (latest && JSON.stringify(latest) !== JSON.stringify(seen)) {
      setDraftMessage(themeText.draftChanged);
    } else if (latest !== null) {
      setDraftMessage(themeText.draftSaveError);
    }
    setDecidingDraft(false);
  }

  useLayoutEffect(() => {
    if (welcome === 'done' && !focusWelcomeWords) main.current?.focus();
  }, [welcome, focusWelcomeWords]);

  useLayoutEffect(() => {
    if (selected === 'settings' && focusAbout.current) {
      focusAbout.current = false;
      aboutHeading.current?.focus();
    }
  }, [selected, chatCoversPage]);

  const openSearch = useCallback((opener?: HTMLElement | null) => {
    if (searching) {
      searchInput.current?.focus();
      searchInput.current?.select();
      return;
    }
    beforeSearchFocus.current = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setSearchHasQuery(false);
    setSearching(true);
  }, [searching]);

  const closeSearch = useCallback((restoreFocus: boolean) => {
    restoreSearchFocus.current = restoreFocus;
    setSearching(false);
    setSearchHasQuery(false);
  }, []);

  useLayoutEffect(() => {
    if (!searching && restoreSearchFocus.current) {
      restoreSearchFocus.current = false;
      searchButton.current?.focus();
    }
  }, [searching]);

  useEffect(() => {
    if (welcome !== 'done' || controls.busy || pending) return;
    function shortcuts(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        openSearch();
      } else if (key === 'j') {
        event.preventDefault();
        setChatOpen(open => !open);
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [welcome, controls.busy, pending, openSearch]);

  useEffect(() => {
    function onAskAssistant() {
      setChatOpen(true);
    }
    function onOpenSettings() {
      if (selected === 'settings') return;
      guard(() => {
        setTarget(undefined);
        revealPage('settings');
      });
    }
    window.addEventListener('dashboard:ask-assistant', onAskAssistant);
    window.addEventListener('dashboard:open-settings', onOpenSettings);
    return () => {
      window.removeEventListener('dashboard:ask-assistant', onAskAssistant);
      window.removeEventListener('dashboard:open-settings', onOpenSettings);
    };
  }, [selected]);

  function guard(action: () => void) {
    if (pageDirty.current) setPending(() => action);
    else action();
  }

  function guardProfile(action: () => void) {
    if (pageDirty.current || chatDirty.current) setPending(() => action);
    else action();
  }

  async function savePreferences(next: ProfilePreferences) {
    const request = ++preferenceRequest.current;
    setPreferences(next);
    setSavingPreferences(true);
    setPreferenceError('');
    const save = preferenceQueue.current.then(async () => {
      const result = await window.dashboard.savePreferences(token, next);
      if (result.ok) savedPreferences.current = next;
      return result.ok;
    });
    preferenceQueue.current = save.then(() => {}, () => {});
    const saved = await save.catch(() => false);
    if (request !== preferenceRequest.current) return;
    if (!saved) {
      setPreferences(savedPreferences.current);
      setPreferenceError(en.preferenceSaveError);
    }
    setSavingPreferences(false);
  }

  function saveSeeThrough() {
    if (seeThroughPreview === undefined) return;
    setSeeThroughPreview(undefined);
    if (seeThroughPreview !== (preferences.seeThrough ?? 0)) {
      void savePreferences({ ...preferences, seeThrough: seeThroughPreview });
    }
  }

  function revealPage(id: string) {
    setSeeThroughPreview(undefined);
    setFocusWelcomeWords(false);
    setChatLarge(false);
    if (automaticChatCoverRef.current) setChatOpen(false);
    select(id);
  }

  function openModule(moduleId: string, destination: { itemId?: string; initialDue?: string }) {
    guard(() => {
      revealPage('module:' + moduleId);
      setTarget(previous => ({ ...destination, visit: (previous?.visit ?? 0) + 1 }));
    });
  }

  function choose(item: { moduleId: string; id: string }) {
    openModule(item.moduleId, { itemId: item.id });
  }

  const dueList = { token, results: due.results, failed: due.failed, choose };
  const links: { id: string; label: string; icon: IconName }[] = [
    { id: 'home', label: en.home, icon: 'home' },
    { id: 'due', label: en.due.count(due.results?.count ?? 0), icon: 'clock' },
    { id: 'calendar', label: calendarText.title, icon: 'calendar' },
    ...modules.filter(({ Page }) => Page)
      .map(({ manifest }) => ({
        id: 'module:' + manifest.id,
        label: manifest.translations.en.navigation,
        icon: manifest.icon,
      })),
    { id: 'settings', label: en.settings, icon: 'settings' },
  ];

  return (
    <UnsavedContext.Provider value={report}>
      {welcome !== 'loading' && <BackdropCanvas backdrop={shownTheme.backdrop} motion={preferences.motion} mode={shownMode} />}
      <div className="workspace-frame">
        <div className="workspace" inert={welcome !== 'done'} data-starting={welcome !== 'done' || undefined}>
          <div className="nav-slot">
            <nav ref={navRef} aria-label={en.navigation}
              data-searching={searching || undefined}
              data-has-query={(searching && searchHasQuery) || undefined}>
              <button ref={searchButton} type="button" className="nav-search-trigger"
                aria-keyshortcuts="Control+K Meta+K"
                inert={searching} aria-hidden={searching || undefined}
                disabled={controls.busy} onClick={event => openSearch(event.currentTarget)}>
                <Icon name="search" /><span>{en.search.title}</span>
              </button>
              {searching && (
                <Search token={token} navRef={navRef} inputRef={searchInput}
                  onQueryChange={setSearchHasQuery}
                  close={closeSearch} choose={hit => {
                    closeSearch(false);
                    choose(hit);
                  }} />
              )}
              <div className="nav-menu" inert={searching && searchHasQuery}
                aria-hidden={searching && searchHasQuery ? true : undefined}>
                <button ref={chatButton} type="button" aria-expanded={chatOpen} aria-controls="chat-panel"
                  aria-keyshortcuts="Control+J Meta+J" disabled={controls.busy}
                  onClick={() => {
                    if (searching) closeSearch(false);
                    setChatOpen(open => !open);
                  }}><Icon name="sparkles" /><span>{chatText.title}</span></button>
                {(selected !== 'home' || !due.results?.count) && selected !== 'due' && (due.failed || due.results?.incomplete) &&
                  <span className="due-meta" role="status">{due.failed ? en.due.failed : en.due.incomplete}</span>}
                <div className="nav-highlight" aria-hidden="true" />
                <div className="nav-hover-highlight" aria-hidden="true" />
                <ul>
                  {links.map(({ id, label, icon }) => (
                    <li key={id}>
                      <button type="button" disabled={controls.busy}
                        aria-current={selected === id ? 'page' : undefined}
                        onClick={() => {
                          if (searching) closeSearch(false);
                          if (selected === id) revealPage(id);
                          else guard(() => {
                            setTarget(undefined);
                            revealPage(id);
                          });
                        }}>
                        <Icon name={icon} />
                        <span>{label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {updates.status?.available && (
                  <button type="button" className="nav-update" disabled={controls.busy}
                    onClick={() => {
                      if (searching) closeSearch(false);
                      if (selected === 'settings') {
                        if (chatCoversPage) {
                          focusAbout.current = true;
                          revealPage('settings');
                        } else aboutHeading.current?.focus();
                      } else {
                        guard(() => {
                          setTarget(undefined);
                          focusAbout.current = true;
                          revealPage('settings');
                        });
                      }
                    }}>
                    {aboutText.navAvailable(updates.status.available)}
                  </button>
                )}
              </div>
            </nav>
          </div>
          <div ref={workspaceContent} className="workspace-content" data-chat-cover={chatCoversPage || undefined}>
            <div className="workspace-main" inert={chatCoversPage} data-theme-draft={(welcome === 'done' && !!activeAssistantDraft) || undefined}>
              <main ref={main} tabIndex={-1}>
                <div key={welcome === 'done' ? selected : 'welcome'} className="page-view">
                  {welcome === 'done' && selected === 'home' && <DashboardHome token={token} name={name}
                    due={due.results?.count ? <section aria-labelledby="home-due-heading">
                      <h2 id="home-due-heading">{en.due.now}</h2>
                      <DueList {...dueList} />
                    </section> : null} />}
                  {welcome === 'done' && selected === 'due' && <>
                    <h1>{en.due.title}</h1>
                    <DueList {...dueList} />
                  </>}
                  {welcome === 'done' && selected === 'calendar' && <Calendar token={token} choose={choose}
                    add={(id, initialDue) => openModule(id, { initialDue })} />}
                  {welcome === 'done' && Page && <Page key={target?.visit ?? 0} token={token}
                    itemId={target?.itemId} initialDue={target?.initialDue} />}
                  {selected === 'settings' && <>
                    <h1>{en.settings}</h1>
                    <section className="preference-fields" aria-labelledby="profile-preferences-heading">
                      <h2 id="profile-preferences-heading">{en.profilePreferences}</h2>
                      <PreferenceFields value={preferences} change={next => void savePreferences(next)}
                        disabled={savingPreferences || controls.busy} />
                      <label className="see-through">
                        {en.seeThrough.label}
                        <input type="range" min={0} max={100} step={1} value={seeThrough}
                          aria-valuetext={en.seeThrough.value(seeThrough)}
                          disabled={controls.busy}
                          onChange={event => setSeeThroughPreview(event.currentTarget.valueAsNumber)}
                          onPointerUp={saveSeeThrough} onKeyUp={saveSeeThrough} onBlur={saveSeeThrough} />
                        <span className="see-through-ends" aria-hidden="true">
                          <span>{en.seeThrough.solid}</span><span>{en.seeThrough.clear}</span>
                        </span>
                      </label>
                      <fieldset className="see-through-places" disabled={seeThrough === 0 || controls.busy || savingPreferences}>
                        <legend>{en.seeThrough.applyTo}</legend>
                        {seeThroughPlaces.map(place => (
                          <label key={place}>
                            <input type="checkbox" checked={glassPlaces.includes(place)} onChange={event => {
                              const checked = event.currentTarget.checked;
                              void savePreferences({ ...preferences,
                                seeThroughPlaces: seeThroughPlaces.filter(option => option === place ? checked : glassPlaces.includes(option)),
                              });
                            }} />
                            {en.seeThrough.places[place]}
                          </label>
                        ))}
                      </fieldset>
                      <p className="see-through-off">{en.seeThrough.off}</p>
                      {!chosenTheme.theme.backdrop?.strength && <p>{en.seeThrough.hint}</p>}
                      {preferenceError && <p role="alert">{preferenceError}</p>}
                    </section>
                    <WelcomeSettingsSection token={token} name={name} pages={links} value={welcomeSettings}
                      onSaved={setWelcomeSettings} disabled={controls.busy} focusWords={focusWelcomeWords} />
                    <AssistantSettingsSection token={token} value={assistant} onSaved={setAssistant}
                      disabled={controls.busy || assistantReadError} />
                    {assistantReadError && <p role="alert">{assistantText.readError}</p>}
                    <Themes key={editorVisit} token={token} value={themes} change={setThemes} preview={setDraft}
                      mode={mode} disabled={controls.busy || themeReadError || decidingDraft} permissionVersion={permissionVersion} />
                    {themeReadError && <p role="alert">{themeText.readError}</p>}
                    <ProfilePicker {...controls} guard={guardProfile} previewAppearance={setSetupMode} />
                    <Permissions token={token} onChange={() => setPermissionVersion(version => version + 1)} />
                    <About {...updates} disabled={controls.busy} headingRef={aboutHeading} />
                  </>}
                </div>
              </main>
              {welcome === 'done' && activeAssistantDraft && (
                <section className="theme-draft-bar" aria-label={themeText.draftRegion}>
                  <span className="theme-draft-title" role="status">{themeText.draftTrying(activeAssistantDraft.name, shownDraft.current.version)}</span>
                  <div className="theme-draft-modes" role="group" aria-label={en.appearance}>
                    {modes.map(option => (
                      <button key={option} type="button" aria-pressed={shownMode === option}
                        disabled={decidingDraft} onClick={() => {
                          setSetupMode(undefined);
                          setDraftMode(option);
                        }}>
                        {themeText.modes[option]}
                      </button>
                    ))}
                  </div>
                  <div className="theme-draft-actions">
                    <button type="button" className="button-primary"
                      disabled={decidingDraft || themes.themes.length >= themeLimit}
                      onClick={() => void decideDraft(true)}>
                      {themeText.draftKeep}
                    </button>
                    <button type="button" disabled={decidingDraft} onClick={() => void decideDraft(false)}>
                      {themeText.draftDiscard}
                    </button>
                    <button type="button" disabled={decidingDraft} onClick={() => {
                      window.dispatchEvent(new CustomEvent('dashboard:ask-assistant', {
                        detail: { text: themeText.draftAskPrompt(activeAssistantDraft.name) },
                      }));
                    }}>
                      {themeText.draftAsk}
                    </button>
                  </div>
                  {themes.themes.length >= themeLimit && (
                    <p className="theme-draft-message">{themeText.draftLimit}</p>
                  )}
                  {draftMessage && <p className="theme-draft-message" role="status">{draftMessage}</p>}
                </section>
              )}
            </div>
            <ChatPanel
              token={token}
              assistantName={assistant.name}
              open={chatOpen}
              dock={preferences}
              changeDock={dock => void savePreferences({ ...preferences, ...dock })}
              large={chatLarge && !automaticChatCover}
              setLarge={setChatLarge}
              narrow={narrow}
              coversPage={chatCoversPage}
              workspaceSize={workspaceSize}
              close={() => {
                setChatLarge(false);
                setChatOpen(false);
                chatButton.current?.focus();
              }}
              openSettings={() => {
                if (selected === 'settings') {
                  revealPage('settings');
                  return;
                }
                guard(() => {
                  setTarget(undefined);
                  revealPage('settings');
                });
              }}
              onDirtyChange={reportChatDirty}
              permissionVersion={permissionVersion}
            />
          </div>
        </div>
        <DueMessage results={due.results} openedAt={due.openedAt} paused={welcome !== 'done' || controls.busy || !!pending}
          choose={choose} />
      </div>
      <WordSourcePreview token={token} />
      {welcome === 'show' && <Welcome name={name} token={token} settings={welcomeSettings} pages={links}
        wordIndex={welcomeWordIndex} onDone={destination => {
          if (destination) {
            revealPage(destination.page);
            setTarget(destination.itemId ? { itemId: destination.itemId, visit: 1 } : undefined);
            setFocusWelcomeWords(!!destination.words);
          }
          setWelcome('done');
        }} />}
      {pending && <LeaveDialog decide={leave => {
        setPending(null);
        const returnFocus = beforeSearchFocus.current;
        beforeSearchFocus.current = null;
        if (leave) {
          setDraft(undefined);
          setEditorVisit(visit => visit + 1);
          setSetupMode(undefined);
          pending();
        } else if (returnFocus?.isConnected) {
          returnFocus.focus();
        }
      }} />}
      <Approvals token={token} paused={welcome !== 'done' || !!pending || controls.busy} />
    </UnsavedContext.Provider>
  );
}

function Shell() {
  const [systemDark, setSystemDark] = useState(systemScheme.matches);
  const [forced, setForced] = useState(forcedColors.matches);
  const [setupMode, setSetupMode] = useState<Mode>();
  const [starting, setStarting] = useState(true);
  const [list, setList] = useState<ProfileList | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateError, setUpdateError] = useState<UpdateControls['error']>(null);
  const bridge = window.dashboard;

  useEffect(() => {
    const updateScheme = () => setSystemDark(systemScheme.matches);
    const updateForced = () => setForced(forcedColors.matches);
    systemScheme.addEventListener('change', updateScheme);
    forcedColors.addEventListener('change', updateForced);
    updateScheme();
    updateForced();
    return () => {
      systemScheme.removeEventListener('change', updateScheme);
      forcedColors.removeEventListener('change', updateForced);
    };
  }, []);

  const resolveAppearance = useCallback((appearance: ProfilePreferences['appearance']) =>
    appearance === 'system' ? (systemDark ? 'dark' : 'light') : appearance, [systemDark]);

  useLayoutEffect(() => {
    if (!starting && !list?.active) {
      document.documentElement.dataset.motion = 'calm';
      const themeSymbol = applyTheme(activeTheme(defaultThemes).theme, setupMode ?? resolveAppearance('system'), false);
      const symbolColor = resolveTitleBarSymbol(themeSymbol);
      if (symbolColor) void window.dashboard.setTitleBarColor(symbolColor);
    }
  }, [forced, starting, list?.active, resolveAppearance, setupMode]);

  async function refresh() {
    const result = await bridge.listProfiles();
    if (result.ok) {
      setList(result.value);
    }
    else setError(en.errors[result.code]);
    return result;
  }

  useEffect(() => {
    void bridge.updatesAtStart().then(result => {
      if (result.ok) setUpdateStatus(result.value);
    });
    async function start() {
      const result = await refresh();
      if (result.ok && !result.value.active && result.value.last) {
        const opened = await bridge.switchProfile(null, result.value.last);
        if (!opened.ok) setError(en.errors[opened.code]);
        await refresh();
      }
      setBusy(false);
      setStarting(false);
    }
    void start();
  }, []);

  async function activate(action: () => Promise<CallResult<ActiveProfile>>) {
    setBusy(true);
    setError('');
    const result = await action();
    if (!result.ok) setError(en.errors[result.code]);
    await refresh();
    setBusy(false);
  }

  const updates: UpdateControls = {
    status: updateStatus,
    busy: updateBusy,
    error: updateError,
    check: async () => {
      setUpdateBusy(true);
      setUpdateError(null);
      const result = await bridge.checkForUpdates();
      if (result.ok) setUpdateStatus(result.value);
      else setUpdateError('unreachable');
      setUpdateBusy(false);
    },
    setAutomatic: async (automatic: boolean) => {
      setUpdateBusy(true);
      setUpdateError(null);
      const result = await bridge.setAutomaticUpdateCheck(automatic);
      if (result.ok) setUpdateStatus(result.value);
      else setUpdateError('notSaved');
      setUpdateBusy(false);
    },
    openPage: async () => {
      setUpdateBusy(true);
      await bridge.openUpdatePage();
      setUpdateBusy(false);
    },
  };

  const active = list?.active;
  const controls = { list, busy, error, activate, resolveAppearance, forced };
  if (starting) return null;

  return (
    <div className="app-shell">
      <div className="titlebar">
        <span className="titlebar-title">{en.title}</span>
        <MenuBar hasProfile={!!active} />
      </div>
      {active ? (
        <Workspace key={active.token} token={active.token}
          name={list.profiles.find(profile => profile.id === active.id)?.name ?? ''} controls={controls} updates={updates} />
      ) : (
        <main className="profile-screen">
          <ProfilePicker {...controls} guard={action => action()} previewAppearance={setSetupMode} />
        </main>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Shell />);
