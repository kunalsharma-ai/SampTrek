'use client';
import { ExternalLink, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ErrorBox, Field, Loading, PageHeader, Section, Toggle } from '@/components/ui';
import { api, get } from '@/lib/api';
import { FEATURE_PAGES, SHOT } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';

/** Mirrors apps/api/src/super-admin/website-seo.ts (websiteSeoSchema). */
interface PageSeo { title?: string; description?: string; keywords?: string; ogImage?: string; noindex?: boolean; canonical?: string }
interface WebsiteSeo {
  siteUrl?: string; pages?: Record<string, PageSeo>;
  ga4Id?: string; gtmId?: string; googleVerification?: string; bingVerification?: string;
  organization?: { name?: string; email?: string; phone?: string; address?: string; country?: string; sameAs?: string[] };
  altText?: Record<string, string>; twitterHandle?: string; defaultOgImage?: string;
  schema?: { organization?: boolean; software?: boolean; faq?: boolean; breadcrumbs?: boolean };
  sitemapExclude?: string[]; redirects?: { from: string; to: string }[]; disallow?: string[];
}

const PAGES = [
  ...Object.entries(SITE_PAGES).map(([key, p]) => ({ key, ...p })),
  ...FEATURE_PAGES.map((f) => ({ key: `features/${f.slug}`, path: `/features/${f.slug}`, title: f.title, description: f.description, keywords: f.keywords })),
];
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/**
 * Super Admin → Website & SEO (docs/WEBSITE_SEO.md): everything about how the public website appears in search and
 * social apps, changed here without touching code. Empty fields keep the written defaults shown as grey text.
 */
export default function WebsiteSeoPage() {
  const [s, setS] = useState<WebsiteSeo | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string>('home');
  useEffect(() => { get<WebsiteSeo>('/super-admin/website').then(setS).catch(setError); }, []);
  const base = useMemo(() => (s?.siteUrl || 'https://samptrek.sampledge.com').replace(/\/$/, ''), [s?.siteUrl]);
  if (!s) return error ? <ErrorBox error={error} /> : <Loading />;

  const set = (patch: Partial<WebsiteSeo>) => { setSaved(false); setS({ ...s, ...patch }); };
  const setPage = (key: string, patch: PageSeo) => {
    const cur = { ...(s.pages?.[key] ?? {}), ...patch };
    (Object.keys(cur) as (keyof PageSeo)[]).forEach((k) => { if (cur[k] === '' || cur[k] === false) delete cur[k]; });
    const pages = { ...(s.pages ?? {}), [key]: cur };
    if (!Object.keys(cur).length) delete pages[key];
    set({ pages });
  };
  const org = s.organization ?? {};
  const save = async () => {
    setBusy(true); setError(null);
    try { setS(await api<WebsiteSeo>('/super-admin/website', { method: 'PUT', json: s })); setSaved(true); } catch (e) { setError(e); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Website & SEO" subtitle="How the public SampTrek website looks in Google, Bing and social apps: page titles, descriptions, social cards, structured data, sitemap, robots.txt, redirects and analytics. Leave a field empty to keep the default shown in grey."
        actions={<>
          <a className="btn-ghost" href="/home" target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Open website</a>
          <button className="btn-primary" onClick={save} disabled={busy}><Save className="h-4 w-4" />{busy ? 'Saving…' : 'Save'}</button>
        </>} />
      <ErrorBox error={error} />
      {saved && <div className="mb-4 rounded-lg bg-ok/10 p-3 text-sm text-ok" role="status">Saved. The website picks up the change within five minutes.</div>}

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title="Website address and search consoles">
          <div className="grid gap-4">
            <Field label="Website address" hint="Used for canonical links, the sitemap and social cards."><input className="input" placeholder="https://samptrek.sampledge.com" value={s.siteUrl ?? ''} onChange={(e) => set({ siteUrl: e.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Google Analytics 4 id" hint="G-XXXXXXX. Loads only on the website."><input className="input font-mono" placeholder="G-" value={s.ga4Id ?? ''} onChange={(e) => set({ ga4Id: e.target.value.trim() })} /></Field>
              <Field label="Google Tag Manager id" hint="GTM-XXXXXX. If set, GA4 runs through Tag Manager."><input className="input font-mono" placeholder="GTM-" value={s.gtmId ?? ''} onChange={(e) => set({ gtmId: e.target.value.trim() })} /></Field>
              <Field label="Google Search Console code" hint="Only the content value of the verification meta tag."><input className="input font-mono" value={s.googleVerification ?? ''} onChange={(e) => set({ googleVerification: e.target.value.trim() })} /></Field>
              <Field label="Bing Webmaster code" hint="Only the content value of msvalidate.01."><input className="input font-mono" value={s.bingVerification ?? ''} onChange={(e) => set({ bingVerification: e.target.value.trim() })} /></Field>
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              <a className="btn-ghost" target="_blank" rel="noreferrer" href="https://search.google.com/search-console">Search Console</a>
              <a className="btn-ghost" target="_blank" rel="noreferrer" href="https://www.bing.com/webmasters">Bing Webmaster</a>
              <a className="btn-ghost" target="_blank" rel="noreferrer" href={`https://search.google.com/test/rich-results?url=${encodeURIComponent(base + '/home')}`}>Rich Results Test</a>
              <a className="btn-ghost" target="_blank" rel="noreferrer" href={`https://pagespeed.web.dev/analysis?url=${encodeURIComponent(base + '/home')}`}>PageSpeed Insights</a>
              <a className="btn-ghost" target="_blank" rel="noreferrer" href="/sitemap.xml">sitemap.xml</a>
              <a className="btn-ghost" target="_blank" rel="noreferrer" href="/robots.txt">robots.txt</a>
            </div>
          </div>
        </Section>

        <Section title="Company details (structured data and contact)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name"><input className="input" placeholder="Sampledge" value={org.name ?? ''} onChange={(e) => set({ organization: { ...org, name: e.target.value } })} /></Field>
            <Field label="Country" hint="Two letters, e.g. IN"><input className="input uppercase" maxLength={2} value={org.country ?? ''} onChange={(e) => set({ organization: { ...org, country: e.target.value.toUpperCase() } })} /></Field>
            <Field label="Support email"><input className="input" type="email" value={org.email ?? ''} onChange={(e) => set({ organization: { ...org, email: e.target.value } })} /></Field>
            <Field label="Support phone"><input className="input" value={org.phone ?? ''} onChange={(e) => set({ organization: { ...org, phone: e.target.value } })} /></Field>
            <div className="sm:col-span-2"><Field label="Address"><input className="input" value={org.address ?? ''} onChange={(e) => set({ organization: { ...org, address: e.target.value } })} /></Field></div>
            <div className="sm:col-span-2"><Field label="Official profiles" hint="One https:// address per line (LinkedIn, X, YouTube…)."><textarea className="input min-h-[80px]" value={(org.sameAs ?? []).join('\n')} onChange={(e) => set({ organization: { ...org, sameAs: lines(e.target.value) } })} /></Field></div>
          </div>
        </Section>

        <Section title="Social cards">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="X (Twitter) account"><input className="input" placeholder="@sampledge" value={s.twitterHandle ?? ''} onChange={(e) => set({ twitterHandle: e.target.value.trim() })} /></Field>
            <Field label="Default share picture" hint="https:// address, 1200 × 630."><input className="input" placeholder={`${base}/site/og/samptrek-og.jpg`} value={s.defaultOgImage ?? ''} onChange={(e) => set({ defaultOgImage: e.target.value })} /></Field>
          </div>
        </Section>

        <Section title="Structured data">
          <p className="mb-3 text-sm text-muted">Blocks search engines read to understand the site. Reviews and ratings are never added: SampTrek shows no made-up ratings.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {([['organization', 'Organisation and contact'], ['software', 'Software application'], ['faq', 'FAQ answers'], ['breadcrumbs', 'Breadcrumbs']] as const).map(([k, label]) => (
              <Toggle key={k} label={label} checked={s.schema?.[k] !== false} onChange={(v) => set({ schema: { ...(s.schema ?? {}), [k]: v } })} />
            ))}
          </div>
        </Section>
      </div>

      <Section title={`Pages (${PAGES.length})`} className="mt-6">
        <p className="mb-3 text-sm text-muted">Titles up to 60–70 characters and descriptions up to 155–170 work best. Each page needs its own title and description.</p>
        <div className="divide-y divide-line rounded-xl border border-line">
          {PAGES.map((p) => {
            const o = s.pages?.[p.key] ?? {};
            const changed = Object.keys(o).length > 0;
            return (
              <details key={p.key} open={open === p.key} onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOpen(p.key)}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <span className="font-mono text-xs text-muted">{p.path}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{o.title || p.title}</span>
                  {o.noindex && <span className="rounded-full bg-warn/15 px-2 py-0.5 text-xs text-warn">noindex</span>}
                  {changed && <span className="rounded-full bg-brand/15 px-2 py-0.5 text-xs text-brand">changed</span>}
                </summary>
                <div className="grid gap-4 px-4 pb-4 lg:grid-cols-2">
                  <Field label={`Meta title · ${(o.title || p.title).length}/70`}><input className="input" maxLength={70} placeholder={p.title} value={o.title ?? ''} onChange={(e) => setPage(p.key, { title: e.target.value })} /></Field>
                  <Field label="Keywords" hint="Comma separated. Write them naturally into the page; no stuffing."><input className="input" placeholder={p.keywords.join(', ')} value={o.keywords ?? ''} onChange={(e) => setPage(p.key, { keywords: e.target.value })} /></Field>
                  <div className="lg:col-span-2"><Field label={`Meta description · ${(o.description || p.description).length}/170`}><textarea className="input min-h-[70px]" maxLength={170} placeholder={p.description} value={o.description ?? ''} onChange={(e) => setPage(p.key, { description: e.target.value })} /></Field></div>
                  <Field label="Canonical address" hint="Only if another address should rank for this page."><input className="input" placeholder={`${base}${p.path}`} value={o.canonical ?? ''} onChange={(e) => setPage(p.key, { canonical: e.target.value })} /></Field>
                  <Field label="Share picture" hint="https:// address, 1200 × 630."><input className="input" value={o.ogImage ?? ''} onChange={(e) => setPage(p.key, { ogImage: e.target.value })} /></Field>
                  <Toggle label="Hide from search engines (noindex, also left out of the sitemap)" checked={!!o.noindex} onChange={(v) => setPage(p.key, { noindex: v })} />
                  {/* Search result preview */}
                  <div className="rounded-lg border border-line p-3 text-sm lg:col-span-2" aria-label="Search result preview">
                    <div className="truncate text-xs text-muted">{(o.canonical || base + p.path).replace(/^https:\/\//, '')}</div>
                    <div className="truncate text-[17px] text-[#1a0dab] dark:text-[#8ab4f8]">{o.title || p.title}</div>
                    <div className="line-clamp-2 text-muted">{o.description || p.description}</div>
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      </Section>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="Redirects (301)">
          <p className="mb-3 text-sm text-muted">When a page moves, send its old address to the new one so visitors and search ranking follow.</p>
          <div className="space-y-2">
            {(s.redirects ?? []).map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <input className="input font-mono" aria-label="From" placeholder="/old-page" value={r.from} onChange={(e) => set({ redirects: (s.redirects ?? []).map((x, n) => (n === i ? { ...x, from: e.target.value } : x)) })} />
                <span className="text-muted">→</span>
                <input className="input font-mono" aria-label="To" placeholder="/new-page" value={r.to} onChange={(e) => set({ redirects: (s.redirects ?? []).map((x, n) => (n === i ? { ...x, to: e.target.value } : x)) })} />
                <button className="btn-ghost px-2" aria-label="Remove redirect" onClick={() => set({ redirects: (s.redirects ?? []).filter((_, n) => n !== i) })}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            <button className="btn-ghost" onClick={() => set({ redirects: [...(s.redirects ?? []), { from: '', to: '' }] })}><Plus className="h-4 w-4" />Add redirect</button>
          </div>
        </Section>

        <Section title="Sitemap and robots.txt">
          <div className="grid gap-4">
            <Field label="Leave out of the sitemap" hint="One address per line, e.g. /login"><textarea className="input min-h-[80px] font-mono" value={(s.sitemapExclude ?? []).join('\n')} onChange={(e) => set({ sitemapExclude: lines(e.target.value) })} /></Field>
            <Field label="Extra addresses to keep search engines out of" hint="The application, portals and survey links are always kept out."><textarea className="input min-h-[80px] font-mono" value={(s.disallow ?? []).join('\n')} onChange={(e) => set({ disallow: lines(e.target.value) })} /></Field>
          </div>
        </Section>
      </div>

      <Section title="Screenshot alt text" className="mt-6">
        <p className="mb-3 text-sm text-muted">What screen readers and image search read for each picture on the website.</p>
        <div className="grid gap-3 lg:grid-cols-2">
          {(Object.keys(SHOT) as (keyof typeof SHOT)[]).map((k) => (
            <Field key={k} label={k}><input className="input" maxLength={200} placeholder={SHOT[k].alt} value={s.altText?.[k] ?? ''} onChange={(e) => { const altText = { ...(s.altText ?? {}), [k]: e.target.value }; if (!e.target.value) delete altText[k]; set({ altText }); }} /></Field>
          ))}
        </div>
      </Section>
      <div className="mt-6 flex justify-end"><button className="btn-primary" onClick={save} disabled={busy}><Save className="h-4 w-4" />{busy ? 'Saving…' : 'Save'}</button></div>
    </>
  );
}
