'use client';
/**
 * SampConnect chat inside SampTrek (docs/SAMPCONNECT_CHAT.md): the launcher in the bottom-right corner of
 * every page, the panel that holds the SampConnect frame, and the on-screen cards for colleagues' messages
 * and calls while the panel is closed.
 *
 * Security: the frame is signed in with a one-use code in the URL fragment (from POST /sampconnect/chat/launch).
 * Messages from the frame are accepted only from its origin AND its window; messages to it name that origin.
 * SampConnect never appears in the bell, the tab title or SampTrek's sounds.
 */
import clsx from 'clsx';
import { ExternalLink, Maximize2, MessagesSquare, Minimize2, Phone, RefreshCw, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, get, post } from '@/lib/api';

export interface ChatStatus {
  state: 'OFF' | 'PENDING' | 'READY' | 'FAILED';
  account: 'NONE' | 'PENDING' | 'READY' | 'FAILED';
  message: string | null;
  teamChatOpen: boolean;
}
interface Card { id: string; title: string; body: string; kind: 'message' | 'call' }
interface Ctx {
  status: ChatStatus | null;
  /** Show a Chat button on people (SampConnect is on for this person). */
  available: boolean;
  /** Opens the panel, wide, on the direct chat with this colleague. */
  chatWith: (userId: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}

const SampConnectContext = createContext<Ctx | null>(null);
export const useSampConnect = () => useContext(SampConnectContext);

const SLOW_MS = 20_000;
const PRELOAD_MS = 3_000;
const MESSAGE_CARD_MS = 8_000;
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : '');
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'SampConnect did not open.');

export function SampConnectProvider({ enabled, covered, children }: { enabled: boolean; covered: boolean; children: React.ReactNode }) {
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [open, setOpenState] = useState(false);
  const [wide, setWide] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [tabError, setTabError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [burst, setBurst] = useState(0);
  const [cards, setCards] = useState<Card[]>([]);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const unreadRef = useRef(0);
  const launching = useRef(false);

  const refresh = useCallback(() => {
    if (!enabled) return;
    get<ChatStatus>('/sampconnect/chat/status').then(setStatus).catch(() => setStatus(null));
  }, [enabled]);
  useEffect(() => {
    refresh();
    if (!enabled) return;
    const t = setInterval(refresh, 120_000);
    return () => clearInterval(t);
  }, [enabled, refresh]);

  /** Signs the frame in with a fresh one-use code. */
  const launch = useCallback(async (withUserId?: string) => {
    if (launching.current) return;
    launching.current = true;
    setLoading(true);
    setError(null);
    setSlow(false);
    try {
      const r = await post<{ url: string; origin: string }>('/sampconnect/chat/launch', { view: 'embed', ...(withUserId ? { withUserId } : {}) });
      setReady(false);
      setOrigin(r.origin);
      setSrc(r.url);
    } catch (e) {
      setError(errorText(e));
      setLoading(false);
    } finally {
      launching.current = false;
    }
  }, []);

  const on = enabled && !!status && status.state !== 'OFF';

  // Sign the frame in 3 seconds after the page loads when the organisation is ready, so unread counts and calls work
  // before anyone opens the panel. Otherwise only when someone opens it (that also makes the organisation).
  useEffect(() => {
    if (!on || src || status?.state !== 'READY' || status.account === 'FAILED') return;
    const t = setTimeout(() => void launch(), PRELOAD_MS);
    return () => clearTimeout(t);
  }, [on, src, status, launch]);

  // Switched off for this person: drop the frame.
  useEffect(() => {
    if (on) return;
    setSrc(null);
    setOrigin(null);
    setOpenState(false);
    setUnread(0);
    setCards([]);
  }, [on]);

  const conversation = useRef<string | null>(null);
  const postToFrame = useCallback((msg: Record<string, unknown>) => {
    const w = frame.current?.contentWindow;
    if (w && origin) w.postMessage(msg, origin);
  }, [origin]);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (next) {
      setCards([]);
      if (!src && !launching.current) void launch();
    }
  }, [src, launch]);

  // Tell SampConnect whenever the panel opens or closes: closed means no tones, pop-ups or vibration.
  useEffect(() => {
    if (ready) postToFrame({ type: 'sampconnect:shown', shown: open });
  }, [open, ready, postToFrame]);

  // Slow: no ready 20 seconds after the frame got its address.
  useEffect(() => {
    if (!src || ready) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [src, ready]);

  // Messages from the frame: its origin and its window only, and only the shapes we know.
  useEffect(() => {
    if (!origin) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || !frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object' || typeof d.type !== 'string') return;
      switch (d.type) {
        case 'sampconnect:ready':
          setReady(true);
          setLoading(false);
          setSlow(false);
          setError(null);
          frame.current.contentWindow?.postMessage({ type: 'sampconnect:shown', shown: openRef.current }, origin);
          refresh();
          break;
        case 'sampconnect:unread': {
          const n = typeof d.count === 'number' && Number.isInteger(d.count) && d.count >= 0 ? Math.min(d.count, 100_000) : null;
          if (n === null) return;
          if (n > unreadRef.current) setBurst((b) => b + 1);
          unreadRef.current = n;
          setUnread(n);
          break;
        }
        case 'sampconnect:notify': {
          if (openRef.current) return; // SampConnect shows its own pop-ups while the panel is open
          const id = clip(d.id, 200);
          if (!id) return;
          const card: Card = { id, title: clip(d.title, 120) || 'SampConnect', body: clip(d.body, 300), kind: d.kind === 'call' ? 'call' : 'message' };
          setCards((cs) => [...cs.filter((c) => c.id !== id), card].slice(-3));
          if (card.kind === 'message') setTimeout(() => setCards((cs) => cs.filter((c) => c.id !== id)), MESSAGE_CARD_MS);
          break;
        }
        case 'sampconnect:conversation':
          // The open chat, so "Open full SampConnect" opens the same one (v2, 5.4).
          conversation.current = d.id === null ? null : clip(d.id, 200) || null;
          break;
        case 'sampconnect:call':
          // A ringing call shows as a card from notify; nothing else to do here.
          break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, refresh]);

  // Escape closes the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenState(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  /** Open full SampConnect in its own tab. The empty tab opens first, so pop-up blockers allow it. */
  const openTab = useCallback(async () => {
    setTabError(null);
    const tab = window.open('', '_blank');
    if (!tab) {
      setTabError('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
      return;
    }
    tab.opener = null;
    try {
      const conversationId = conversation.current;
      const r = await post<{ url: string }>('/sampconnect/chat/launch', { view: 'tab', ...(conversationId ? { conversationId } : {}) });
      tab.location.href = r.url;
    } catch (e) {
      tab.close();
      setTabError(errorText(e));
    }
  }, []);

  const chatWith = useCallback((userId: string) => {
    setWide(true);
    setOpenState(true);
    setCards([]);
    void launch(userId);
  }, [launch]);

  const openCard = useCallback((c: Card) => {
    setCards((cs) => cs.filter((x) => x.id !== c.id));
    setOpenState(true);
    postToFrame({ type: 'sampconnect:open', id: c.id });
  }, [postToFrame]);

  const ctx = useMemo<Ctx>(() => ({ status, available: on, chatWith, open, setOpen }), [status, on, chatWith, open, setOpen]);
  const retry = () => { setSrc(null); void launch(); };

  return (
    <SampConnectContext.Provider value={ctx}>
      {children}
      {on && (
        <>
          <Panel open={open} wide={wide} setWide={setWide} close={() => setOpenState(false)} openTab={openTab} src={src} frame={frame}
            loading={loading && !ready} error={error} slow={slow && !ready} tabError={tabError} retry={retry} />
          <Launcher open={open} unread={unread} burst={burst} hidden={covered} toggle={() => setOpen(!open)} />
          {!open && cards.length > 0 && <Cards cards={cards} onOpen={openCard} onDismiss={(id) => setCards((cs) => cs.filter((c) => c.id !== id))} />}
        </>
      )}
    </SampConnectContext.Provider>
  );
}

/** Extra room at the bottom of every page while the launcher is on screen, so nothing ends under it. */
export function useLauncherPadding(): string {
  const c = useSampConnect();
  return c?.available ? 'pb-[144px] lg:pb-[112px]' : '';
}

function usePortal() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  return el;
}

function Launcher({ open, unread, burst, hidden, toggle }: { open: boolean; unread: number; burst: number; hidden: boolean; toggle: () => void }) {
  const body = usePortal();
  if (!body) return null;
  const label = open ? 'Close SampConnect' : `Open SampConnect, ${unread} unread`;
  return createPortal(
    <div className={clsx('sc-launcher fixed z-[45]', open && 'sc-launcher-open', hidden && 'hidden')} data-sampconnect-launcher>
      {/* Two ripples on load and again when the unread count goes up (bursts only, never a loop). */}
      <span key={`r${burst}`} aria-hidden className="pointer-events-none absolute inset-0">
        <span className="sc-ripple absolute inset-0 rounded-full" />
        <span className="sc-ripple sc-ripple-2 absolute inset-0 rounded-full" />
      </span>
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={label} title="SampConnect" className="sc-btn relative flex h-14 w-14 items-center justify-center gap-2 overflow-hidden rounded-full text-white lg:w-auto lg:pl-4 lg:pr-5">
        <span aria-hidden className="sc-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2" />
        <span key={`w${burst}`} className={clsx('sc-icon relative grid place-items-center', burst > 0 && 'sc-wave-once')}>
          {open ? <X className="h-6 w-6" /> : <MessagesSquare className="h-6 w-6" />}
        </span>
        <span className="relative hidden whitespace-nowrap text-sm font-semibold lg:inline">SampConnect</span>
      </button>
      {unread > 0 && (
        <span key={`b${unread}`} aria-hidden className="sc-badge absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums text-white">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </div>,
    body,
  );
}

function Panel(p: {
  open: boolean; wide: boolean; setWide: (w: boolean) => void; close: () => void; openTab: () => void; src: string | null; frame: React.RefObject<HTMLIFrameElement | null>;
  loading: boolean; error: string | null; slow: boolean; tabError: string | null; retry: () => void;
}) {
  const body = usePortal();
  if (!body) return null;
  return createPortal(
    <section
      aria-label="SampConnect"
      aria-hidden={!p.open}
      inert={!p.open}
      data-sampconnect-panel={p.open ? 'open' : 'closed'}
      className={clsx(
        'sc-panel fixed z-40 flex flex-col overflow-hidden border border-line bg-[rgb(var(--bg))] shadow-2xl',
        'inset-x-0 bottom-0 top-16 sm:inset-x-auto sm:bottom-24 sm:right-3 sm:top-20 sm:rounded-2xl lg:right-6 lg:top-20 lg:bottom-24',
        p.wide ? 'sm:w-[calc(100vw-24px)] lg:w-[min(1280px,calc(100vw-48px))]' : 'sm:w-[416px] lg:w-[480px]',
        p.open ? 'sc-panel-open visible' : 'pointer-events-none invisible',
      )}
    >
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-3">
        <MessagesSquare className="h-4 w-4 text-brand" />
        <h2 className="mr-auto text-sm font-semibold">SampConnect</h2>
        <button type="button" className="hidden h-8 w-8 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink sm:grid" onClick={() => p.setWide(!p.wide)} aria-label={p.wide ? 'Make smaller' : 'Make larger'} title={p.wide ? 'Make smaller' : 'Make larger'}>
          {p.wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink" onClick={p.openTab} aria-label="Open full SampConnect" title="Open full SampConnect">
          <ExternalLink className="h-4 w-4" />
        </button>
        <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink" onClick={p.close} aria-label="Close" title="Close (Esc)">
          <X className="h-4 w-4" />
        </button>
      </header>
      {p.tabError && <div className="shrink-0 bg-bad/10 px-4 py-2 text-xs text-bad" role="alert">{p.tabError}</div>}
      {p.slow && (
        <div className="shrink-0 space-y-2 bg-warn/10 px-4 py-3 text-xs text-warn" role="status" data-sampconnect-slow>
          <p>SampConnect has not opened here. Your SampConnect may not allow this SampTrek address yet (SampConnect Console → SampTrek link), or it needs updating.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={p.openTab}><ExternalLink className="h-3.5 w-3.5" />Open full SampConnect</button>
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={p.retry}><RefreshCw className="h-3.5 w-3.5" />Try again</button>
          </div>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {p.src && (
          <iframe
            ref={p.frame}
            src={p.src}
            title="SampConnect"
            className="absolute inset-0 h-full w-full border-0"
            allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; fullscreen"
            referrerPolicy="no-referrer"
          />
        )}
        {p.loading && !p.error && <div className="absolute inset-0 grid place-items-center bg-[rgb(var(--bg))] text-sm text-muted">Opening SampConnect…</div>}
        {p.error && (
          <div className="absolute inset-0 grid place-items-center bg-[rgb(var(--bg))] p-6 text-center" role="alert">
            <div className="max-w-xs space-y-3">
              <p className="text-sm">{p.error}</p>
              <button type="button" className="btn-primary mx-auto" onClick={p.retry}><RefreshCw className={clsx('h-4 w-4', p.loading && 'animate-spin')} />Try again</button>
            </div>
          </div>
        )}
      </div>
    </section>,
    body,
  );
}

function Cards({ cards, onOpen, onDismiss }: { cards: Card[]; onOpen: (c: Card) => void; onDismiss: (id: string) => void }) {
  const body = usePortal();
  if (!body) return null;
  return createPortal(
    <div className="fixed bottom-[calc(140px+env(safe-area-inset-bottom))] end-4 z-[46] flex w-[320px] max-w-[calc(100vw-32px)] flex-col gap-2 lg:bottom-[96px] lg:end-6" aria-live="polite" data-sampconnect-cards>
      {cards.map((c) => (
        <div key={c.id} className="anim-pop flex items-start gap-3 rounded-xl border border-line bg-panel p-3 shadow-xl">
          <span className={clsx('grid h-8 w-8 shrink-0 place-items-center rounded-full text-white', c.kind === 'call' ? 'bg-ok' : 'bg-brand')}>
            {c.kind === 'call' ? <Phone className="h-4 w-4" /> : <MessagesSquare className="h-4 w-4" />}
          </span>
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(c)}>
            <span className="block text-[11px] font-medium uppercase tracking-wide text-muted">SampConnect{c.kind === 'call' ? ' · call' : ''}</span>
            <span className="block truncate text-sm font-semibold">{c.title}</span>
            {c.body && <span className="line-clamp-2 block text-xs text-muted">{c.body}</span>}
          </button>
          <button type="button" className="grid h-6 w-6 shrink-0 place-items-center rounded text-muted hover:bg-sunken" onClick={() => onDismiss(c.id)} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
        </div>
      ))}
    </div>,
    body,
  );
}

/** A Chat button for a colleague: opens the panel wide on your direct chat with them. Hidden when SampConnect is off. */
export function ChatWithButton({ userId, selfId, className }: { userId: string; selfId: string; className?: string }) {
  const c = useSampConnect();
  if (!c?.available || userId === selfId) return null;
  return (
    <button type="button" className={clsx('btn-ghost px-2 py-1 text-xs', className)} onClick={() => c.chatWith(userId)} title="Chat in SampConnect">
      <MessagesSquare className="h-3.5 w-3.5" />Chat
    </button>
  );
}
