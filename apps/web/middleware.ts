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

export async function middleware(req: NextRequest) {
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
