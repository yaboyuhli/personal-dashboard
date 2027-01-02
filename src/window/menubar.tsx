import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { MenuCommand } from '../shared/bridge.ts';
import en from './en.ts';

type MenuAction =
  | { type: 'separator' }
  | {
    type: 'item';
    id: string;
    label: string;
    shortcut?: string;
    disabled?: boolean;
    command?: MenuCommand;
    edit?: boolean;
    onSelect?: () => void;
  };

type MenuGroup = {
  id: string;
  label: string;
  items: MenuAction[];
};

const blockedSelector = 'dialog[open], [role="alertdialog"], .welcome-overlay';
const narrowQuery = window.matchMedia('(width < 40rem)');
const subscribeNarrow = (change: () => void) => {
  narrowQuery.addEventListener('change', change);
  return () => narrowQuery.removeEventListener('change', change);
};
const isNarrow = () => narrowQuery.matches;

function isWindowMaximized(): boolean {
  return window.outerWidth >= window.screen.availWidth && window.outerHeight >= window.screen.availHeight;
}

export function MenuBar({ hasProfile }: { hasProfile: boolean }) {
  const isMac = document.documentElement.dataset.platform === 'mac';
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
  const [blocked, setBlocked] = useState(() => !!document.querySelector(blockedSelector));
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [activeItem, setActiveItem] = useState(-1);
  const [maximized, setMaximized] = useState(isWindowMaximized);

  const barRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const altAlone = useRef(false);

  const text = en.menu;

  const groups = useMemo<MenuGroup[]>(() => {
    const fileItems: MenuAction[] = [
      {
        type: 'item',
        id: 'settings',
        label: text.settings,
        disabled: !hasProfile,
        onSelect: () => window.dispatchEvent(new CustomEvent('dashboard:open-settings')),
      },
      { type: 'separator' },
      { type: 'item', id: 'close', label: text.closeWindow, shortcut: 'Ctrl+W', command: 'close' },
      { type: 'item', id: 'exit', label: text.exit, command: 'exit' },
    ];
    const editItems: MenuAction[] = [
      { type: 'item', id: 'undo', label: text.undo, shortcut: 'Ctrl+Z', command: 'undo', edit: true },
      { type: 'item', id: 'redo', label: text.redo, shortcut: 'Ctrl+Y', command: 'redo', edit: true },
      { type: 'separator' },
      { type: 'item', id: 'cut', label: text.cut, shortcut: 'Ctrl+X', command: 'cut', edit: true },
      { type: 'item', id: 'copy', label: text.copy, shortcut: 'Ctrl+C', command: 'copy', edit: true },
      { type: 'item', id: 'paste', label: text.paste, shortcut: 'Ctrl+V', command: 'paste', edit: true },
      { type: 'separator' },
      { type: 'item', id: 'selectAll', label: text.selectAll, shortcut: 'Ctrl+A', command: 'selectAll', edit: true },
    ];
    const viewItems: MenuAction[] = [
      { type: 'item', id: 'zoomIn', label: text.zoomIn, shortcut: 'Ctrl++', command: 'zoomIn' },
      { type: 'item', id: 'zoomOut', label: text.zoomOut, shortcut: 'Ctrl+-', command: 'zoomOut' },
      { type: 'item', id: 'resetZoom', label: text.normalSize, shortcut: 'Ctrl+0', command: 'resetZoom' },
      { type: 'separator' },
      { type: 'item', id: 'toggleFullscreen', label: text.fullScreen, shortcut: 'F11', command: 'toggleFullscreen' },
    ];
    const windowItems: MenuAction[] = [
      { type: 'item', id: 'minimize', label: text.minimize, command: 'minimize' },
      { type: 'item', id: 'toggleMaximize', label: maximized ? text.restore : text.maximize, command: 'toggleMaximize' },
    ];

    if (narrow) {
      return [{
        id: 'menu',
        label: text.compact,
        items: [
          ...fileItems,
          { type: 'separator' },
          ...editItems,
          { type: 'separator' },
          ...viewItems,
          { type: 'separator' },
          ...windowItems,
        ],
      }];
    }
    return [
      { id: 'file', label: text.file, items: fileItems },
      { id: 'edit', label: text.edit, items: editItems },
      { id: 'view', label: text.view, items: viewItems },
      { id: 'window', label: text.window, items: windowItems },
    ];
  }, [hasProfile, maximized, narrow, text]);

  const currentItems = openIndex !== null ? groups[openIndex]?.items ?? [] : [];

  const isInsideMenu = useCallback((node: Node | null) => {
    if (!node) return false;
    return !!(barRef.current?.contains(node) || popupRef.current?.contains(node));
  }, []);

  const captureFocus = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && !isInsideMenu(active)) {
      previousFocus.current = active;
    }
  }, [isInsideMenu]);

  const restoreFocus = useCallback(() => {
    const target = previousFocus.current;
    previousFocus.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, []);

  const closeMenu = useCallback((restore: boolean) => {
    setOpenIndex(null);
    setActiveItem(-1);
    if (restore) restoreFocus();
  }, [restoreFocus]);

  const firstEnabled = useCallback((items: MenuAction[], fromEnd = false) => {
    if (fromEnd) {
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (item.type === 'item' && !item.disabled) return i;
      }
      return -1;
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type === 'item' && !item.disabled) return i;
    }
    return -1;
  }, []);

  const openMenu = useCallback((index: number, focusItem?: 'first' | 'last') => {
    captureFocus();
    setMaximized(isWindowMaximized());
    setOpenIndex(index);
    const items = groups[index]?.items ?? [];
    if (focusItem) setActiveItem(firstEnabled(items, focusItem === 'last'));
    else setActiveItem(-1);
  }, [captureFocus, firstEnabled, groups]);

  // Observe welcome overlay and modal dialogs so menus are unreachable while they are open.
  useLayoutEffect(() => {
    if (isMac) return;
    function update() {
      const next = !!document.querySelector(blockedSelector);
      setBlocked(next);
      if (next) {
        setOpenIndex(null);
        setActiveItem(-1);
      }
    }
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    update();
    return () => observer.disconnect();
  }, [isMac]);

  // Close menu if layout switches between narrow and wide.
  useEffect(() => {
    setOpenIndex(null);
    setActiveItem(-1);
  }, [narrow]);

  // Position top-layer popover directly under the active trigger button, clamped inside the window.
  useLayoutEffect(() => {
    if (isMac) return;
    const popup = popupRef.current;
    if (!popup) return;
    if (openIndex === null) {
      if (popup.matches(':popover-open')) popup.hidePopover();
      return;
    }
    if (!popup.matches(':popover-open')) popup.showPopover();
    const trigger = triggerRefs.current[openIndex];
    if (!trigger) return;
    const triggerRect = trigger.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const margin = 4;
    const left = Math.min(Math.max(margin, triggerRect.left), Math.max(margin, window.innerWidth - popupRect.width - margin));
    const top = Math.min(triggerRect.bottom + 2, Math.max(margin, window.innerHeight - popupRect.height - margin));
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
  }, [isMac, openIndex, narrow]);

  // Move DOM focus to the highlighted menuitem when activeItem changes.
  useLayoutEffect(() => {
    if (openIndex !== null && activeItem >= 0) {
      itemRefs.current[activeItem]?.focus({ preventScroll: true });
    }
  }, [openIndex, activeItem]);

  // Global Alt (alone) / F10 toggle and outside click / blur close.
  useEffect(() => {
    if (isMac) return;
    function toggleBar() {
      if (isInsideMenu(document.activeElement) || openIndex !== null) {
        closeMenu(true);
      } else {
        captureFocus();
        triggerRefs.current[0]?.focus();
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (blocked) {
        altAlone.current = false;
        return;
      }
      if (event.key === 'Alt' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.repeat) {
        altAlone.current = true;
      } else {
        altAlone.current = false;
      }
      if (event.key === 'F10' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        toggleBar();
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.key === 'Alt' && altAlone.current) {
        altAlone.current = false;
        if (blocked) return;
        event.preventDefault();
        toggleBar();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (openIndex === null) return;
      if (!isInsideMenu(event.target as Node | null)) {
        closeMenu(false);
      }
    }
    function onBlur() {
      altAlone.current = false;
      if (openIndex !== null) closeMenu(false);
    }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [blocked, captureFocus, closeMenu, isInsideMenu, isMac, openIndex]);

  if (isMac) return null;

  function activate(item: Extract<MenuAction, { type: 'item' }>) {
    if (item.disabled) return;
    const target = previousFocus.current;
    previousFocus.current = null;
    setOpenIndex(null);
    setActiveItem(-1);
    if (item.onSelect) {
      item.onSelect();
      return;
    }
    if (item.command) {
      if (item.edit || (item.command !== 'close' && item.command !== 'exit')) {
        if (target?.isConnected) target.focus({ preventScroll: true });
      }
      void window.dashboard.menuCommand(item.command);
    }
  }

  function stepItem(delta: number) {
    if (!currentItems.length) return;
    let index = activeItem;
    for (let step = 0; step < currentItems.length; step++) {
      index = (index + delta + currentItems.length) % currentItems.length;
      const item = currentItems[index];
      if (item.type === 'item' && !item.disabled) {
        setActiveItem(index);
        return;
      }
    }
  }

  function onTriggerKeyDown(index: number, event: ReactKeyboardEvent<HTMLButtonElement>) {
    const count = groups.length;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + 1) % count;
      if (openIndex !== null) openMenu(next, 'first');
      else triggerRefs.current[next]?.focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (index - 1 + count) % count;
      if (openIndex !== null) openMenu(prev, 'first');
      else triggerRefs.current[prev]?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openMenu(index, 'first');
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(index, 'last');
    } else if (event.key === 'Home') {
      event.preventDefault();
      triggerRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      triggerRefs.current[count - 1]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const char = event.key.toLowerCase();
      for (let offset = 1; offset <= count; offset++) {
        const candidate = (index + offset) % count;
        if (groups[candidate].label.toLowerCase().startsWith(char)) {
          event.preventDefault();
          triggerRefs.current[candidate]?.focus();
          return;
        }
      }
    }
  }

  function onPopupKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (openIndex === null) return;
    const count = groups.length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      stepItem(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      stepItem(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveItem(firstEnabled(currentItems, false));
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveItem(firstEnabled(currentItems, true));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      openMenu((openIndex + 1) % count, 'first');
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      openMenu((openIndex - 1 + count) % count, 'first');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      closeMenu(false);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const item = currentItems[activeItem];
      if (item?.type === 'item') activate(item);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const char = event.key.toLowerCase();
      for (let offset = 1; offset <= currentItems.length; offset++) {
        const candidate = (Math.max(activeItem, 0) + offset) % currentItems.length;
        const item = currentItems[candidate];
        if (item.type === 'item' && !item.disabled && item.label.toLowerCase().startsWith(char)) {
          event.preventDefault();
          setActiveItem(candidate);
          return;
        }
      }
    }
  }

  return (
    <>
      <div ref={barRef} className="menubar" role="menubar" aria-label={text.bar}
        inert={blocked || undefined} aria-hidden={blocked || undefined}>
        {groups.map((group, index) => (
          <button
            key={group.id}
            ref={el => { triggerRefs.current[index] = el; }}
            type="button"
            role="menuitem"
            className="menubar-trigger"
            aria-haspopup="menu"
            aria-expanded={openIndex === index}
            tabIndex={openIndex === index || (openIndex === null && index === 0) ? 0 : -1}
            onMouseDown={event => {
              event.preventDefault();
              captureFocus();
            }}
            onClick={() => {
              if (openIndex === index) closeMenu(true);
              else openMenu(index);
            }}
            onMouseEnter={() => {
              if (openIndex !== null && openIndex !== index) openMenu(index);
            }}
            onKeyDown={event => onTriggerKeyDown(index, event)}
          >
            {group.label}
          </button>
        ))}
      </div>
      <div
        ref={popupRef}
        className="menu-popup"
        role="menu"
        popover="manual"
        aria-label={openIndex !== null ? groups[openIndex]?.label : undefined}
        onKeyDown={onPopupKeyDown}
      >
        {currentItems.map((entry, index) => entry.type === 'separator' ? (
          <div key={`sep-${index}`} role="separator" className="menu-separator" />
        ) : (
          <button
            key={entry.id}
            ref={el => { itemRefs.current[index] = el; }}
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={entry.disabled}
            tabIndex={activeItem === index ? 0 : -1}
            data-active={activeItem === index || undefined}
            onMouseDown={event => event.preventDefault()}
            onMouseEnter={() => { if (!entry.disabled) setActiveItem(index); }}
            onClick={() => activate(entry)}
          >
            <span>{entry.label}</span>
            {entry.shortcut && <span className="menu-shortcut" aria-hidden="true">{entry.shortcut}</span>}
          </button>
        ))}
      </div>
    </>
  );
}
