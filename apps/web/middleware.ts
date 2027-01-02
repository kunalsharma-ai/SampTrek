import { NextResponse, type NextRequest } from 'next/server';

/**
 * Permanent (301) redirects the Super Admin manages in Super Admin → Website & SEO (docs/WEBSITE_SEO.md), so an old
 * address keeps its visitors and search ranking when a page moves. The list is read from the API and kept for five
 * minutes; if the API cannot be reached nothing is redirected and the request carries on as usual.
 */
const API = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
let cache: { at: number; map: Map<string, string> } | null = null;
let loading: Promise<Map<string, string>> | null = null;

async function redirects(): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < 300_000) return cache.map;
  loading ??= fetch(`${API}/api/v1/public/website`, { signal: AbortSignal.timeout(1500) })
    .then((r) => (r.ok ? r.json() : {}))
    .then((s: { redirects?: { from: string; to: string }[] }) => new Map((s.redirects ?? []).map((r) => [r.from.replace(/\/$/, '') || '/', r.to])))
    .catch(() => cache?.map ?? new Map<string, string>())
    .then((map) => { cache = { at: Date.now(), map }; loading = null; return map; });
  return loading;
}

/**
 * SampTrek closed or in maintenance from the Master Samp Console (docs/MASTER_CONSOLE.md). Closed: every page shows the
 * message, except the Console Admin and the sign-in page, where only Super Admins get in. In maintenance only /paused
 * does, where lib/api.ts sends people who are at work. When the API does not answer, the last known state goes on.
 */
interface AppState { state: 'open' | 'closed' | 'maintenance'; message: string | null }
let state: { at: number; value: AppState | null } = { at: 0, value: null };
let asking: Promise<AppState | null> | null = null;
async function appState(fresh = false): Promise<AppState | null> {
  if (!fresh && Date.now() - state.at < 5000) return state.value;
  asking ??= fetch(`${API}/api/v1/public/state`, { signal: AbortSignal.timeout(1500), cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<AppState>) : state.value))
    .catch(() => state.value)
    .then((value) => { state = { at: Date.now(), value }; asking = null; return value; });
  return asking;
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function paused(message: string | null, head: boolean) {
  const text = escapeHtml(message ?? 'SampTrek cannot be reached at the moment. Please try again soon.').replace(/\n/g, '<br>');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>SampTrek</title><style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5rem;padding:1.5rem;box-sizing:border-box;background:#130f2b;color:#f4f2ff;font-family:system-ui,sans-serif;text-align:center}
img{width:56px;height:56px}h1{margin:0;max-width:34rem;font-size:1.35rem;font-weight:600;line-height:1.55;overflow-wrap:anywhere}nav{display:flex;gap:1.25rem;font-size:.95rem}a{color:#c9c3e6}</style></head>
<body><img src="/icon.svg" alt="SampTrek"><h1>${text}</h1><nav><a href="/">Try again</a><a href="/console/login">Console Admin</a></nav></body></html>`;
  return new NextResponse(head ? null : html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '300' } });
}

export async function middleware(req: NextRequest) {
  const at = req.nextUrl.pathname;
  const now = await appState(at === '/paused');
  if (at === '/paused' && now?.state === 'open') return NextResponse.redirect(new URL('/', req.url));
  if (at === '/paused' || (now?.state === 'closed' && !/^\/(console|login)(\/|$)/.test(at))) return paused(now?.message ?? null, req.method === 'HEAD');
  if (req.method !== 'GET' && req.method !== 'HEAD') return NextResponse.next();
  const map = await redirects();
  if (!map.size) return NextResponse.next();
  const path = req.nextUrl.pathname.replace(/\/$/, '') || '/';
  const to = map.get(path);
  if (!to || to === path) return NextResponse.next();
  return NextResponse.redirect(to.startsWith('http') ? to : new URL(to + req.nextUrl.search, req.url), 301);
}

// Only page addresses: never Next.js files, the API proxy, pictures, fonts or other files with an extension.
export const config = { matcher: ['/((?!_next/|api/|.*\\.[a-zA-Z0-9]+$).*)'] };
