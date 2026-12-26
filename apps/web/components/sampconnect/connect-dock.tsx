'use client';
import './dock.css';
import clsx from 'clsx';
import { ExternalLink, Maximize2, MessagesSquare, Minimize2, PhoneIncoming, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTheme } from '@/components/theme';
import { get, post } from '@/lib/api';

type ConnectMessage =
  | { type: 'ready' } | { type: 'unread'; count: number } | { type: 'notify'; id: string; title: string; body: string; kind: 'message' | 'call' };

/** Reads one message of the SampConnect frame. Anything that is not exactly as agreed is ignored. */
function readConnectMessage(data: unknown): ConnectMessage | null {
  if (!data || typeof data !== 'object') return null;
  const m = data as Record<string, unknown>;
  if (m.type === 'sampconnect:ready') return { type: 'ready' };
  if (m.type === 'sampconnect:unread') return Number.isInteger(m.count) && (m.count as number) >= 0 ? { type: 'unread', count: Math.min(m.count as number, 100_000) } : null;
  if (m.type === 'sampconnect:notify') {
    if (typeof m.id !== 'string' || !m.id || m.id.length > 200 || typeof m.title !== 'string') return null;
    return { type: 'notify', id: m.id, title: m.title.slice(0, 120), body: typeof m.body === 'string' ? m.body.slice(0, 300) : '', kind: m.kind === 'call' ? 'call' : 'message' };
  }
  return null;
}

/** The unread count and calls work before anybody opens the panel, but the page itself loads first. */
const SIGN_IN_AFTER_MS = 3_000, SLOW_AFTER_MS = 20_000, CARD_MS = 6_000, MAX_CARDS = 4;
const ALLOW = 'camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; fullscreen';

interface Frame { n: number; url: string; origin: string }
interface Card { id: string; title: string; body: string; kind: 'message' | 'call' }
const small = () => window.matchMedia('(max-width: 1023.98px)').matches;

/**
 * SampConnect in the corner of every page: the launcher, and a panel with SampConnect itself, already signed in. The
 * panel stays loaded while it is closed, so the unread count stays right and a call goes on.
 */
export function ConnectDock({ onOpen }: { onOpen: () => void }) {
  const pathname = usePathname();
  const [on, setOn] = useState(false);
  // Asked again on the next page while it is off, so the button appears soon after the server owner has connected it.
  const page = on ? '' : pathname;
  useEffect(() => {
    const look = () => get<{ on: boolean }>('/sampconnect/status').then((s) => setOn(s.on)).catch(() => undefined);
    void look();
    const t = setInterval(look, 5 * 60_000);
    return () => clearInterval(t);
  }, [page]);
  return on ? <Dock onOpen={onOpen} /> : null;
}

function Dock({ onOpen }: { onOpen: () => void }) {
  const pathname = usePathname();
  const { prefs } = useTheme();
  // People who asked for less movement in Theme Studio get none here
  const still = prefs.motion === 'essential';
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [asking, setAsking] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tabError, setTabError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [burst, setBurst] = useState(0);
  const [cards, setCards] = useState<Card[]>([]);
  const iframe = useRef<HTMLIFrameElement>(null);
  const panel = useRef<HTMLElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const turn = useRef(0);
  const count = useRef(0);
  const isOpen = useRef(false);

  const say = useCallback((message: object) => { if (frame) iframe.current?.contentWindow?.postMessage(message, frame.origin); }, [frame]);

  /** Asks for a one-use address and shows it. The address is kept only for the frame. */
  const signIn = useCallback(async () => {
    const n = ++turn.current;
    setAsking(true); setError(null); setSlow(false);
    try {
      const r = await post<{ url: string; origin: string }>('/sampconnect/launch', { view: 'embed' });
      if (n !== turn.current) return;
      setSignedIn(false);
      setFrame({ n, ...r });
    } catch (e) {
      if (n === turn.current) { setFrame(null); setSignedIn(false); setError((e as Error).message); }
    } finally { if (n === turn.current) setAsking(false); }
  }, []);

  const show = useCallback(() => {
    setOpen(true); setCards([]); setTabError(null);
    onOpen();
  }, [onOpen]);
  const close = useCallback(() => {
    if (panel.current?.contains(document.activeElement)) launcher.current?.focus({ preventScroll: true });
    setOpen(false); setTabError(null);
  }, []);

  // Opening signs in when that has not happened yet; otherwise it happens by itself a moment after the page.
  const idle = !frame && !asking && !error;
  useEffect(() => {
    if (!idle) return;
    const t = setTimeout(() => void signIn(), open ? 0 : SIGN_IN_AFTER_MS);
    return () => clearTimeout(t);
  }, [idle, open, signIn]);
  useEffect(() => {
    if (!frame || signedIn) return;
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [frame, signedIn]);

  useEffect(() => { isOpen.current = open; say({ type: 'sampconnect:shown', shown: open }); }, [open, say]);
  useEffect(() => { if (open) panel.current?.focus({ preventScroll: true }); }, [open]);
  // On a phone the panel covers the page, so going to another page closes it.
  useEffect(() => { if (isOpen.current && small()) close(); }, [pathname, close]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog][aria-modal=true]')) close(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [open, close]);

  useEffect(() => {
    if (!frame) return;
    const h = (e: MessageEvent) => {
      if (e.origin !== frame.origin || !iframe.current || e.source !== iframe.current.contentWindow) return;
      const m = readConnectMessage(e.data);
      if (m?.type === 'ready') { setSignedIn(true); setSlow(false); say({ type: 'sampconnect:shown', shown: isOpen.current }); }
      if (m?.type === 'unread') { if (m.count > count.current) setBurst((b) => b + 1); count.current = m.count; setUnread(m.count); }
      if (m?.type === 'notify' && !isOpen.current) {
        const card: Card = { id: m.id, title: m.title, body: m.body, kind: m.kind };
        setCards((c) => [...c.filter((x) => x.id !== card.id), card].slice(-MAX_CARDS));
      }
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, [frame, say]);

  /** The whole application in its own tab. The tab opens before the request because browsers block one that opens later. */
  const full = async () => {
    setTabError(null);
    const tab = window.open('', '_blank');
    if (!tab) return setTabError('Your browser blocked the new tab. Allow pop-ups for SampTrek and try again.');
    tab.document.title = 'SampConnect';
    try {
      const { url } = await post<{ url: string }>('/sampconnect/launch', { view: 'tab' });
      tab.opener = null;
      tab.location.replace(url);
    } catch (e) { tab.close(); setTabError((e as Error).message); }
  };

  const drop = useCallback((id: string) => setCards((c) => c.filter((x) => x.id !== id)), []);
  const label = open ? 'Close SampConnect' : unread ? `Open SampConnect, ${unread} unread` : 'Open SampConnect';
  return (
    <>
      <button ref={launcher} type="button" className={clsx('sc-launcher', still && 'sc-still')} aria-expanded={open} aria-controls="sc-panel" aria-label={label} title="SampConnect" onClick={() => (open ? close() : show())}>
        <span key={`r${burst}`} className="sc-ripple" aria-hidden /><span key={`s${burst}`} className="sc-ripple" aria-hidden />
        <span className="sc-shine" aria-hidden />
        <span className="sc-face">
          <span key={`i${burst}`} className={clsx('sc-icon', burst > 0 && 'sc-wave')}>{open ? <X aria-hidden /> : <MessagesSquare aria-hidden />}</span>
          <span className="sc-label" translate="no">SampConnect</span>
        </span>
        {unread > 0 && <span key={unread} className="sc-badge" aria-hidden>{unread > 99 ? '99+' : unread}</span>}
      </button>

      <section ref={panel} id="sc-panel" className="sc-panel outline-none" data-open={open} data-wide={wide} aria-label="SampConnect" aria-hidden={!open} inert={!open} tabIndex={-1}>
        <header className="flex h-[52px] shrink-0 items-center gap-1 border-b border-line pl-4 pr-2">
          <MessagesSquare className="mr-1.5 h-4 w-4 text-brand" aria-hidden />
          <h2 className="min-w-0 flex-1 truncate text-sm font-bold" translate="no">SampConnect</h2>
          <button type="button" className="sc-tool sc-wide-tool" onClick={() => setWide(!wide)} aria-label={wide ? 'Make smaller' : 'Make larger'} title={wide ? 'Make smaller' : 'Make larger'}>{wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
          <button type="button" className="sc-tool" onClick={() => void full()} aria-label="Open full SampConnect" title="Open full SampConnect"><ExternalLink className="h-4 w-4" /></button>
          <button type="button" className="sc-tool" onClick={close} aria-label="Close" title="Close"><X className="h-4 w-4" /></button>
        </header>
        {tabError && <div className="sc-strip" data-tone="bad" role="alert"><span className="flex-1">{tabError}</span><button type="button" className="sc-tool sc-tool-small" onClick={() => setTabError(null)} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button></div>}
        {slow && !error && (
          <div className="sc-strip" data-tone="warn" role="status">
            <p>SampConnect has not opened here. Your SampConnect may not allow this SampTrek address yet (SampConnect Console, SampTrek link), or it needs updating.</p>
            <button type="button" className="btn-ghost py-1.5 text-xs" onClick={() => void full()}>Open full SampConnect</button>
            <button type="button" className="btn-ghost py-1.5 text-xs" disabled={asking} onClick={() => void signIn()}>Try again</button>
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          {frame && !error && <iframe key={frame.n} ref={iframe} src={frame.url} title="SampConnect" allow={ALLOW} referrerPolicy="no-referrer" className={clsx('absolute inset-0 h-full w-full border-0', !signedIn && !slow && 'opacity-0')} />}
          {!error && !signedIn && !slow && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted" role="status">Opening SampConnect…</p>}
          {error && (
            <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 p-6 text-center" role="alert">
              <p className="max-w-xs text-sm">{error}</p>
              <button type="button" className="btn-primary" disabled={asking} onClick={() => void signIn()}>Try again</button>
            </div>
          )}
        </div>
      </section>

      {!open && cards.length > 0 && (
        <div className="sc-cards" aria-live="polite">
          {cards.map((c) => <NoticeCard key={c.id} c={c} onClose={drop} onOpen={() => { show(); say({ type: 'sampconnect:open', id: c.id }); }} />)}
        </div>
      )}
    </>
  );
}

/** Someone of the person's own organisation wrote or calls while the panel is closed. A call stays until it is dismissed. */
function NoticeCard({ c, onOpen, onClose }: { c: Card; onOpen: () => void; onClose: (id: string) => void }) {
  useEffect(() => {
    if (c.kind === 'call') return;
    const t = setTimeout(() => onClose(c.id), CARD_MS);
    return () => clearTimeout(t);
  }, [c, onClose]);
  return (
    <div className="sc-card" data-kind={c.kind}>
      <button type="button" className="flex min-w-0 flex-1 items-start gap-3 text-left" onClick={onOpen}>
        <span className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-full', c.kind === 'call' ? 'bg-ok/15 text-ok' : 'bg-sunken text-brand')}>{c.kind === 'call' ? <PhoneIncoming className="h-4 w-4" /> : <MessagesSquare className="h-4 w-4" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold" translate="no">{c.title}</span>
          {c.body && <span className="line-clamp-2 text-sm" translate="no">{c.body}</span>}
          <span className="mt-0.5 block text-xs text-muted" translate="no">SampConnect</span>
        </span>
      </button>
      <button type="button" className="sc-tool sc-tool-small shrink-0" onClick={() => onClose(c.id)} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}
