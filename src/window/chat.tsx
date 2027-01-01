import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { ChatSessionStatus } from '../shared/chat.ts';
import { assistantSizeLimits, clampAssistantSize, type AssistantDock } from '../shared/profile-preferences.ts';
import { Icon } from './icons.tsx';
import chatText from './chat-text.ts';
import en from './en.ts';
import { motionOff, openDialogFromTrigger } from './useGlide.ts';
import './chat.css';

const MAX_MESSAGE_LENGTH = 20_000;

type Message = {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  streamed?: boolean;
};

function AssistantLight({ state, size }: { state: 'idle' | 'thinking' | 'replying'; size: 'small' | 'large' }) {
  return (
    <span className="chat-light" data-state={state} data-size={size} aria-hidden="true">
      <span className="chat-light-layer chat-light-a" />
      <span className="chat-light-layer chat-light-b" />
      <span className="chat-light-layer chat-light-c" />
      <span className="chat-light-layer chat-light-core" />
    </span>
  );
}

function StreamingText({ text }: { text: string }) {
  if (!text) return null;
  const parts = text.match(/\S+|\s+/g);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.map((part, index) =>
        /^\s+$/.test(part) ? part : <span key={index} className="chat-word">{part}</span>,
      )}
    </>
  );
}

function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const el = dialog.current;
    openDialogFromTrigger(el);
    cancelBtn.current?.focus();
    return () => el?.close();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="chat-confirm-heading" onCancel={event => {
      event.preventDefault();
      onCancel();
    }}>
      <h2 id="chat-confirm-heading">{title}</h2>
      <p>{body}</p>
      <button ref={cancelBtn} type="button" onClick={onCancel}>{chatText.cancel}</button>{' '}
      <button type="button" className={danger ? 'button-danger' : 'button-primary'} onClick={onConfirm}>
        {confirmLabel}
      </button>
    </dialog>
  );
}

export function useWorkspaceSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export function ChatPanel({
  token, assistantName, open, close, openSettings, onDirtyChange, permissionVersion,
  dock, changeDock, large, setLarge, narrow, coversPage, workspaceSize,
}: {
  token: string;
  assistantName: string;
  open: boolean;
  close: () => void;
  openSettings: () => void;
  onDirtyChange: (dirty: boolean) => void;
  permissionVersion: number;
  dock: AssistantDock;
  changeDock: (dock: AssistantDock) => void;
  large: boolean;
  setLarge: (large: boolean) => void;
  narrow: boolean;
  coversPage: boolean;
  workspaceSize: { width: number; height: number };
}) {
  const [status, setStatus] = useState<ChatSessionStatus | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [replying, setReplying] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [restarted, setRestarted] = useState(false);
  const [canBrief, setCanBrief] = useState<boolean | null>(null);
  const [confirm, setConfirm] = useState<'new' | 'disconnect' | null>(null);

  const bottom = dock.assistantPlace === 'bottom';
  const place = bottom ? 'bottom' : 'side';
  const sizeKey = bottom ? 'assistantBottomHeight' : 'assistantSideWidth';
  const limits = assistantSizeLimits(place, bottom ? workspaceSize.height : workspaceSize.width);
  const [dragSize, setDragSize] = useState<number>();
  const shownSize = clampAssistantSize(dragSize ?? dock[sizeKey] ?? limits.usual, limits);
  const drag = useRef<{ id: number; origin: number; size: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || coversPage) {
      drag.current = null;
      setDragSize(undefined);
    }
  }, [open, coversPage]);

  function endDrag() {
    drag.current = null;
    setDragSize(undefined);
  }

  function pointerPosition(event: PointerEvent<HTMLDivElement>) {
    if (bottom) return -event.clientY;
    return getComputedStyle(event.currentTarget).direction === 'rtl' ? event.clientX : -event.clientX;
  }

  function resizeWithKey(event: KeyboardEvent<HTMLDivElement>) {
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const grow = bottom ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft';
    const shrink = bottom ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight';
    const target = {
      Home: limits.min, End: limits.max,
      [grow]: shownSize + 16, [shrink]: shownSize - 16,
    };
    if (!Object.hasOwn(target, event.key)) return;
    event.preventDefault();
    const size = clampAssistantSize(target[event.key], limits);
    if (size !== shownSize) changeDock({ [sizeKey]: size });
  }

  useEffect(() => {
    if (!open || !large) return;
    function restore(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setLarge(false);
    }
    window.addEventListener('keydown', restore);
    return () => window.removeEventListener('keydown', restore);
  }, [open, large, setLarge]);

  const nextId = useRef(1);
  const conversationIdRef = useRef<string | null>(null);
  const activeReplyIdRef = useRef<string | null>(null);
  const pendingSendRef = useRef(false);
  const assistantMsgIdRef = useRef<number | null>(null);
  const lastUserMessageRef = useRef('');
  const accumulatedTextRef = useRef('');
  const stopPollTimer = useRef<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const atEndRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const connectBtnRef = useRef<HTMLButtonElement>(null);
  const askAgainBtnRef = useRef<HTMLButtonElement>(null);
  const cancelSignInBtnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(false);
  const needsFocusRef = useRef(false);

  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (coversPage && (focused === document.body || focused?.closest('.workspace-main'))) {
      (inputRef.current ?? panelRef.current)?.focus();
    }
  }, [coversPage]);

  const connected = Boolean(status?.signedIn && status?.allowed);
  const tooLong = draft.length > MAX_MESSAGE_LENGTH;
  const busy = replying || stopping || signingIn || disconnecting || Boolean(status?.accountBusy);

  useEffect(() => {
    onDirtyChange(draft.trim().length > 0);
  }, [draft, onDirtyChange]);

  useEffect(() => () => {
    onDirtyChange(false);
    if (stopPollTimer.current !== null) window.clearTimeout(stopPollTimer.current);
  }, [onDirtyChange]);

  const refreshStatus = useCallback(async () => {
    const result = await window.dashboard.chatStatus(token);
    if (result.ok) {
      setStatus(result.value);
      if (conversationIdRef.current && conversationIdRef.current !== result.value.conversationId && assistantMsgIdRef.current !== null) {
        activeReplyIdRef.current = null;
        assistantMsgIdRef.current = null;
        setMessages([]);
        setReplying(false);
        setAnnouncement('');
        setRestarted(true);
      }
      conversationIdRef.current = result.value.conversationId;
      if (result.value.replyId === null) {
        setReplying(false);
        setStopping(false);
      }
    } else {
      setError(en.errors[result.code]);
    }
    return result;
  }, [token]);

  const refreshPermissions = useCallback(async () => {
    const result = await window.dashboard.listPermissions(token);
    if (result.ok) {
      setHasPermission(result.value.some(permission => permission.granted));
      setCanBrief(result.value.some(permission =>
        (permission.name === 'tasks.read' || permission.name === 'reminders.read') && permission.granted));
    }
  }, [token]);

  useEffect(() => {
    // The panel starts empty, so the conversation behind it must be empty too, also after a reload.
    void window.dashboard.chatNewConversation(token).then(refreshStatus);
  }, [refreshStatus, token]);

  useEffect(() => {
    void refreshPermissions();
    if (permissionVersion > 0) void refreshStatus(); // withdrawing a permission starts a new conversation
  }, [permissionVersion, refreshPermissions, refreshStatus]);

  useEffect(() => {
    function onAskAssistant(event: Event) {
      const text = (event as CustomEvent<{ text?: string }>).detail?.text;
      if (typeof text === 'string' && text) {
        setDraft(current => (current === '' ? text : current));
      }
    }
    window.addEventListener('dashboard:ask-assistant', onAskAssistant);
    return () => window.removeEventListener('dashboard:ask-assistant', onAskAssistant);
  }, []);

  useLayoutEffect(() => {
    const opening = open && !wasOpenRef.current;
    if (opening) {
      needsFocusRef.current = true;
    } else if (!open) {
      needsFocusRef.current = false;
    }
    wasOpenRef.current = open;

    if (!open || !needsFocusRef.current || !status) return;
    needsFocusRef.current = false;
    if (!opening && document.activeElement?.closest('main')) return;
    if (signingIn || status.accountBusy) {
      cancelSignInBtnRef.current?.focus();
    } else if (status.signedIn && status.allowed) {
      inputRef.current?.focus();
    } else if (status.signedIn && !status.allowed) {
      askAgainBtnRef.current?.focus();
    } else {
      connectBtnRef.current?.focus();
    }
  }, [open, status, signingIn]);

  useEffect(() => {
    const unsubscribe = window.dashboard.onChatEvent(event => {
      if (conversationIdRef.current && event.conversationId !== conversationIdRef.current) return;
      if (pendingSendRef.current && activeReplyIdRef.current === null) {
        activeReplyIdRef.current = event.replyId;
        pendingSendRef.current = false;
      } else if (activeReplyIdRef.current !== event.replyId) {
        return;
      }

      if (event.state === 'started') {
        setReplying(true);
        setAnnouncement(chatText.replying);
      } else if (event.state === 'delta') {
        accumulatedTextRef.current += event.text;
        const msgId = assistantMsgIdRef.current;
        if (msgId !== null) {
          setMessages(previous => previous.map(message =>
            message.id === msgId ? { ...message, text: message.text + event.text } : message));
        }
      } else if (event.state === 'completed') {
        activeReplyIdRef.current = null;
        pendingSendRef.current = false;
        setReplying(false);
        setAnnouncement(accumulatedTextRef.current);
      } else if (event.state === 'cancelled') {
        activeReplyIdRef.current = null;
        pendingSendRef.current = false;
        setReplying(false);
        setAnnouncement(accumulatedTextRef.current || en.errors.CHAT_CANCELLED);
      } else if (event.state === 'failed') {
        activeReplyIdRef.current = null;
        pendingSendRef.current = false;
        setReplying(false);
        setError(en.errors[event.code]);
        setDraft(current => current === '' ? lastUserMessageRef.current : current);
        setAnnouncement(en.errors[event.code]);
        if (event.code === 'CHAT_SIGN_IN_REQUIRED') {
          setStatus(previous => previous ? { ...previous, signedIn: false } : previous);
        } else if (event.code === 'CHAT_PLAN_REQUIRED') {
          setStatus(previous => previous ? { ...previous, allowed: false } : previous);
        }
      }
    });
    return unsubscribe;
  }, [token]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && atEndRef.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages]);

  const hasMessages = messages.length > 0;
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      if (atEndRef.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasMessages]);

  function handleListScroll() {
    const list = listRef.current;
    if (!list) return;
    atEndRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 24;
  }

  async function startSignIn(consent: boolean) {
    setError('');
    setSigningIn(true);
    const result = await window.dashboard.chatSignIn(token, consent);
    setSigningIn(false);
    if (!result.ok && result.code !== 'CHAT_CANCELLED') {
      setError(en.errors[result.code]);
    }
    const next = await refreshStatus();
    if (next.ok && next.value.signedIn && next.value.allowed && open) {
      needsFocusRef.current = true;
    }
  }

  async function cancelSignIn() {
    await window.dashboard.chatCancel(token);
  }

  async function send(overrideText?: string) {
    const raw = overrideText ?? draft;
    const text = raw.trim();
    if (!text || raw.length > MAX_MESSAGE_LENGTH || busy) return;
    setError('');
    setRestarted(false);
    if (overrideText !== undefined) inputRef.current?.focus(); // its button disappears
    lastUserMessageRef.current = raw;
    if (overrideText === undefined) setDraft('');
    const userId = nextId.current++;
    const assistantId = nextId.current++;
    assistantMsgIdRef.current = assistantId;
    accumulatedTextRef.current = '';
    pendingSendRef.current = true;
    activeReplyIdRef.current = null;
    atEndRef.current = true;
    setReplying(true);
    setAnnouncement(chatText.replying);
    setMessages(previous => [
      ...previous,
      { id: userId, role: 'user', text: raw },
      { id: assistantId, role: 'assistant', text: '', streamed: !motionOff() },
    ]);

    const result = await window.dashboard.chatSend(token, raw);
    if (!result.ok) {
      pendingSendRef.current = false;
      activeReplyIdRef.current = null;
      setReplying(false);
      setError(en.errors[result.code]);
      setDraft(current => current === '' ? lastUserMessageRef.current : current);
      if (result.code === 'CHAT_SIGN_IN_REQUIRED') {
        setStatus(previous => previous ? { ...previous, signedIn: false } : previous);
      } else if (result.code === 'CHAT_PLAN_REQUIRED') {
        setStatus(previous => previous ? { ...previous, allowed: false } : previous);
      }
      return;
    }
    conversationIdRef.current = result.value.conversationId;
    if (pendingSendRef.current) {
      activeReplyIdRef.current = result.value.replyId;
      pendingSendRef.current = false;
    }
  }

  async function stop() {
    setStopping(true);
    await window.dashboard.chatCancel(token);
    const poll = async () => {
      const result = await window.dashboard.chatStatus(token);
      if (!result.ok || result.value.replyId === null) {
        if (result.ok) {
          setStatus(result.value);
          conversationIdRef.current = result.value.conversationId;
        }
        setReplying(false);
        setStopping(false);
        stopPollTimer.current = null;
        return;
      }
      stopPollTimer.current = window.setTimeout(() => void poll(), 50);
    };
    void poll();
  }

  async function startNewConversation() {
    setConfirm(null);
    setError('');
    const result = await window.dashboard.chatNewConversation(token);
    if (result.ok) {
      conversationIdRef.current = result.value;
      activeReplyIdRef.current = null;
      pendingSendRef.current = false;
      assistantMsgIdRef.current = null;
      accumulatedTextRef.current = '';
      setMessages([]);
      setReplying(false);
      setStopping(false);
      setAnnouncement('');
      inputRef.current?.focus();
    } else {
      setError(en.errors[result.code]);
    }
  }

  async function disconnect() {
    setConfirm(null);
    setError('');
    setDisconnecting(true);
    const result = await window.dashboard.chatSignOut(token);
    setDisconnecting(false);
    if (!result.ok) {
      setError(en.errors[result.code]);
    }
    setMessages([]);
    assistantMsgIdRef.current = null;
    setDraft('');
    await refreshStatus();
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!large && event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      close();
    }
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      void send();
    }
  }

  function fillStarter(text: string) {
    if (draft.length > 0) return;
    setDraft(text);
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(text.length, text.length);
    });
  }

  return (
    <aside ref={panelRef} tabIndex={-1} id="chat-panel" className="chat-panel" data-place={place} aria-label={assistantName}
      hidden={!open} onKeyDown={handlePanelKeyDown}
      style={coversPage ? undefined : bottom ? { blockSize: shownSize } : { inlineSize: shownSize }}>
      {!coversPage && (
        <div className="chat-resize" role="separator" tabIndex={0} aria-label={chatText.resize}
          aria-controls="chat-panel" aria-orientation={bottom ? 'horizontal' : 'vertical'}
          aria-valuemin={limits.min} aria-valuemax={limits.max} aria-valuenow={shownSize}
          onKeyDown={resizeWithKey}
          onDoubleClick={() => changeDock({ [sizeKey]: limits.usual })}
          onPointerDown={event => {
            if (event.button !== 0 || drag.current) return;
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, origin: pointerPosition(event), size: shownSize };
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (start?.id === event.pointerId) {
              setDragSize(start.size + pointerPosition(event) - start.origin);
            }
          }}
          onPointerUp={event => {
            const start = drag.current;
            if (start?.id !== event.pointerId) return;
            const size = clampAssistantSize(start.size + pointerPosition(event) - start.origin, limits);
            if (size !== clampAssistantSize(dock[sizeKey] ?? limits.usual, limits)) changeDock({ [sizeKey]: size });
            endDrag();
          }}
          onLostPointerCapture={event => {
            if (drag.current?.id === event.pointerId) endDrag();
          }} />
      )}
      <header className="chat-header">
        <h2>{assistantName}</h2>
        <div className="chat-header-actions">
          {!narrow && (
            <button type="button" className="chat-place-button"
              aria-label={bottom ? chatText.moveSide : chatText.moveBottom}
              title={bottom ? chatText.moveSide : chatText.moveBottom}
              onClick={() => { endDrag(); changeDock({ assistantPlace: bottom ? 'side' : 'bottom' }); }}>
              <Icon name={bottom ? 'dock-side' : 'dock-bottom'} />
            </button>
          )}
          {(!coversPage || large) && (
            <button type="button" aria-label={large ? chatText.makeNormal : chatText.makeLarge}
              title={large ? chatText.makeNormal : chatText.makeLarge}
              onClick={() => { endDrag(); setLarge(!large); }}>
              <Icon name={large ? 'minimize' : 'maximize'} />
            </button>
          )}
          {connected && (
            <button type="button" disabled={busy || messages.length === 0}
              aria-label={chatText.newConversation} title={chatText.newConversation}
              onClick={() => setConfirm('new')}>
              <Icon name="plus" />
            </button>
          )}
          <button type="button" aria-label={chatText.close} title={chatText.close} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
      </header>

      <div className="chat-notices">
        {status && !status.persistent && (
          <div className="chat-notice" role="status"><p>{en.chatTemporarySignIn}</p></div>
        )}
        {status?.reconnect && (
          <div className="chat-notice" role="status"><p>{en.chatReconnect}</p></div>
        )}
        {restarted && <div className="chat-notice" role="status"><p>{chatText.restarted}</p></div>}
        {connected && hasPermission === false && (
          <div className="chat-notice">
            <p>{chatText.noPermissions}</p>
            <button type="button" onClick={openSettings}>{chatText.openSettings}</button>
          </div>
        )}
      </div>

      <div className="chat-body">
        {messages.length > 0 && (
          <ol ref={listRef} className="plain-list chat-messages" aria-label={chatText.conversation} onScroll={handleListScroll}>
            {messages.map(message => {
              const streaming = replying && message.role === 'assistant' && message.id === assistantMsgIdRef.current;
              return (
                <li key={message.id} className="chat-message" data-role={message.role}>
                  <span className="chat-role">
                    {streaming && <AssistantLight state={message.text ? 'replying' : 'thinking'} size="small" />}
                    {message.role === 'user' ? chatText.you : assistantName}
                  </span>
                  <p className="chat-text" dir="auto" data-streaming={streaming || undefined}>
                    {message.streamed ? <StreamingText text={message.text} /> : message.text}
                  </p>
                </li>
              );
            })}
          </ol>
        )}

        {!status && <div className="chat-connect"><p role="status">{chatText.loading}</p></div>}

        {status && (signingIn || status.accountBusy) && (
          <div className="chat-connect">
            <p role="status">{chatText.signingIn}</p>
            <button ref={cancelSignInBtnRef} type="button" onClick={() => void cancelSignIn()}>
              {chatText.cancel}
            </button>
          </div>
        )}

        {status && !signingIn && !status.accountBusy && !status.signedIn && (
          <div className="chat-connect">
            <p>{chatText.connectNotice}</p>
            <p>{chatText.paidPlanNotice}</p>
            <button ref={connectBtnRef} type="button" className="button-primary"
              onClick={() => void startSignIn(false)}>
              {chatText.connect}
            </button>
          </div>
        )}

        {status && !signingIn && !status.accountBusy && status.signedIn && !status.allowed && (
          <div className="chat-connect">
            <p>{chatText.planRequired}</p>
            <button ref={askAgainBtnRef} type="button" className="button-primary"
              onClick={() => void startSignIn(true)}>
              {chatText.askAgain}
            </button>
          </div>
        )}

        {connected && !signingIn && !status?.accountBusy && messages.length === 0 && (
          <div className="chat-messages chat-empty-state">
            <AssistantLight state="idle" size="large" />
            <p className="chat-empty">{chatText.emptyConversation}</p>
            <div className="chat-starters">
              {canBrief && !bottom ? (
                <button type="button" disabled={busy} onClick={() => void send(chatText.starters.briefMessage)}>
                  {chatText.starters.briefLabel}
                </button>
              ) : canBrief === false && hasPermission ? (
                <button type="button" onClick={openSettings}>{chatText.starters.briefAllow}</button>
              ) : null}
              <button type="button" disabled={draft.length > 0} onClick={() => fillStarter(chatText.starters.planPrompt)}>
                {chatText.starters.planLabel}
              </button>
              <button type="button" disabled={draft.length > 0} onClick={() => fillStarter(chatText.starters.widgetPrompt)}>
                {chatText.starters.widgetLabel}
              </button>
              <button type="button" disabled={draft.length > 0} onClick={() => fillStarter(chatText.starters.themePrompt)}>
                {chatText.starters.themeLabel}
              </button>
            </div>
          </div>
        )}
      </div>

      {error && <p className="chat-error" role="alert">{error}</p>}

      {connected && (
        <div className="chat-composer">
          <label className="chat-sr-only" htmlFor="chat-message-input">{chatText.messageLabel}</label>
          <textarea id="chat-message-input" ref={inputRef} dir="auto" value={draft}
            placeholder={chatText.messagePlaceholder}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={handleInputKeyDown} />
          {!bottom && tooLong && <p className="chat-validation" role="alert">{chatText.messageTooLong}</p>}
          <div className="chat-composer-actions">
            <div className="chat-composer-main">
              {replying ? (
                <button type="button" disabled={stopping} onClick={() => void stop()}>{chatText.stop}</button>
              ) : (
                <button type="button" className="button-primary"
                  disabled={busy || !draft.trim() || tooLong}
                  onClick={() => void send()}>
                  {chatText.send}
                </button>
              )}
              {bottom && !hasMessages && canBrief && (
                <button type="button" disabled={busy} onClick={() => void send(chatText.starters.briefMessage)}>
                  {chatText.starters.briefLabel}
                </button>
              )}
            </div>
            <button type="button" className="chat-disconnect" disabled={busy} onClick={() => setConfirm('disconnect')}>
              {chatText.disconnect}
            </button>
          </div>
          {bottom && tooLong && <p className="chat-validation" role="alert">{chatText.messageTooLong}</p>}
        </div>
      )}

      <div className="chat-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {confirm === 'new' && (
        <ConfirmDialog
          title={chatText.newConversationConfirmTitle}
          body={chatText.newConversationConfirmBody}
          confirmLabel={chatText.startNew}
          onConfirm={() => void startNewConversation()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'disconnect' && (
        <ConfirmDialog
          title={chatText.disconnectConfirmTitle}
          body={chatText.disconnectConfirmBody}
          confirmLabel={chatText.disconnect}
          danger
          onConfirm={() => void disconnect()}
          onCancel={() => setConfirm(null)}
        />
      )}
    </aside>
  );
}
