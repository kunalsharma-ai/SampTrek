/**
 * SEO framework of the public website (docs/WEBSITE_SEO.md). Server-only helpers.
 *
 * Every website page calls pageMetadata(key, defaults) from generateMetadata, so it automatically gets a unique
 * title and description, keywords, a canonical address, robots rules, Open Graph and X (Twitter) cards. The
 * Super Admin can replace any of these per page in Super Admin → Website & SEO (saved through the API at
 * /super-admin/website, read here from /public/website) without a code change. When the API cannot be reached the
 * written defaults are used, so the site never renders without metadata.
 */
import type { Metadata } from 'next';
import { FEATURE_PAGES, SHOT, SITE_FAQ, type ShotKey } from './site-content';

export interface PageSeo { title?: string; description?: string; keywords?: string; ogImage?: string; noindex?: boolean; canonical?: string }
export interface WebsiteSeo {
  siteUrl?: string;
  pages?: Record<string, PageSeo>;
  ga4Id?: string; gtmId?: string; googleVerification?: string; bingVerification?: string;
  organization?: { name?: string; email?: string; phone?: string; address?: string; country?: string; sameAs?: string[] };
  altText?: Record<string, string>;
  twitterHandle?: string; defaultOgImage?: string;
  schema?: { organization?: boolean; software?: boolean; faq?: boolean; breadcrumbs?: boolean };
  sitemapExclude?: string[];
  redirects?: { from: string; to: string }[];
  disallow?: string[];
}

const API = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
export const DEFAULT_SITE_URL = 'https://samptrek.sampledge.com';
export const BRAND = 'SampTrek';
export const PUBLISHER = 'Sampledge';

/** The saved SEO settings, cached for five minutes; an empty object when the API is away. */
export async function websiteSeo(): Promise<WebsiteSeo> {
  try {
    const r = await fetch(`${API}/api/v1/public/website`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) });
    return r.ok ? ((await r.json()) as WebsiteSeo) : {};
  } catch {
    return {};
  }
}

/** The public address: the saved one, else the web address the server runs at (unless it is a local one), else the default. */
export function siteUrl(s: WebsiteSeo): string {
  const env = (process.env.NEXT_PUBLIC_WEB_ORIGIN ?? '').replace(/\/$/, '');
  const picked = s.siteUrl || (env.startsWith('https://') ? env : '') || DEFAULT_SITE_URL;
  return picked.replace(/\/$/, '');
}

export const altFor = (s: WebsiteSeo, key: ShotKey) => s.altText?.[key] || SHOT[key].alt;

export interface SeoDefaults { title: string; description: string; keywords: string[]; path: string; image?: string; noindex?: boolean }

/** Metadata for one page: written defaults, with the Super Admin's saved values on top. */
export async function pageMetadata(key: string, d: SeoDefaults): Promise<Metadata> {
  const s = await websiteSeo();
  const base = siteUrl(s);
  const o = s.pages?.[key] ?? {};
  const title = o.title || d.title;
  const description = o.description || d.description;
  const keywords = o.keywords ? o.keywords.split(',').map((k) => k.trim()).filter(Boolean) : d.keywords;
  const canonical = o.canonical || `${base}${d.path}`;
  const image = o.ogImage || d.image || s.defaultOgImage || '/site/og/samptrek-og.jpg';
  const noindex = o.noindex ?? d.noindex ?? false;
  return {
    metadataBase: new URL(base),
    title: { absolute: title },
    description,
    keywords,
    alternates: { canonical },
    robots: noindex ? { index: false, follow: true } : { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
    openGraph: { type: 'website', siteName: BRAND, locale: 'en_US', url: canonical, title, description, images: [{ url: image, width: 1200, height: 630, alt: `${BRAND}: ${title}` }] },
    twitter: { card: 'summary_large_image', title, description, images: [image], ...(s.twitterHandle ? { site: s.twitterHandle } : {}) },
    verification: { ...(s.googleVerification ? { google: s.googleVerification } : {}), ...(s.bingVerification ? { other: { 'msvalidate.01': s.bingVerification } } : {}) },
    authors: [{ name: PUBLISHER }],
    publisher: PUBLISHER,
    category: 'Business software',
  };
}

/* ───────────── Structured data (schema.org JSON-LD). Only facts that are true; no ratings or reviews. ───────────── */

type Ld = Record<string, unknown>;

export function organizationLd(s: WebsiteSeo): Ld {
  const base = siteUrl(s);
  const org = s.organization ?? {};
  return {
    '@type': 'Organization', '@id': `${base}/#organization`, name: org.name || PUBLISHER, url: base,
    logo: { '@type': 'ImageObject', url: `${base}/brand/samptrek-icon-512.png`, width: 512, height: 512 },
    ...(org.sameAs?.length ? { sameAs: org.sameAs } : {}),
    ...(org.address ? { address: { '@type': 'PostalAddress', streetAddress: org.address, ...(org.country ? { addressCountry: org.country } : {}) } } : {}),
    ...(org.email || org.phone ? { contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer support', ...(org.email ? { email: org.email } : {}), ...(org.phone ? { telephone: org.phone } : {}), availableLanguage: ['English', 'Hindi', 'Spanish'], url: `${base}/support` }] } : { contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer support', url: `${base}/support`, availableLanguage: ['English', 'Hindi', 'Spanish'] }] }),
  };
}

export function websiteLd(s: WebsiteSeo): Ld {
  const base = siteUrl(s);
  return { '@type': 'WebSite', '@id': `${base}/#website`, url: `${base}/home`, name: BRAND, description: 'Market research project management and fieldwork software by Sampledge.', publisher: { '@id': `${base}/#organization` }, inLanguage: 'en' };
}

export function softwareLd(s: WebsiteSeo): Ld {
  const base = siteUrl(s);
  return {
    '@type': 'SoftwareApplication', '@id': `${base}/#software`, name: BRAND, alternateName: 'SampTrek by Sampledge',
    applicationCategory: 'BusinessApplication', applicationSubCategory: 'Market research project management',
    operatingSystem: 'Web browser, Android, iOS', url: `${base}/home`, image: `${base}${SHOT.dashboard.src}`,
    description: 'SampTrek runs survey projects from won bid to invoice: respondent security, survey links and redirects, quotas, live fieldwork, client and vendor portals, reconciliation and invoicing.',
    featureList: FEATURE_PAGES.map((f) => f.name),
    publisher: { '@id': `${base}/#organization` },
    screenshot: (['dashboard', 'project', 'security', 'marketplace'] as ShotKey[]).map((k) => ({ '@type': 'ImageObject', url: `${base}${SHOT[k].src}`, caption: altFor(s, k) })),
  };
}

export function webPageLd(s: WebsiteSeo, path: string, name: string, description: string, type = 'WebPage'): Ld {
  const base = siteUrl(s);
  return { '@type': type, '@id': `${base}${path}#webpage`, url: `${base}${path}`, name, description, isPartOf: { '@id': `${base}/#website` }, about: { '@id': `${base}/#software` }, inLanguage: 'en' };
}

export function breadcrumbLd(s: WebsiteSeo, trail: { name: string; path: string }[]): Ld {
  const base = siteUrl(s);
  return { '@type': 'BreadcrumbList', itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: `${base}${t.path}` })) };
}

export function faqLd(items: { q: string; a: string }[]): Ld {
  return { '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
}

export function serviceLd(s: WebsiteSeo, path: string, name: string, description: string): Ld {
  const base = siteUrl(s);
  return { '@type': 'Service', '@id': `${base}${path}#service`, name, description, serviceType: name, provider: { '@id': `${base}/#organization` }, isRelatedTo: { '@id': `${base}/#software` }, areaServed: 'Worldwide', url: `${base}${path}` };
}

/** One @graph with the blocks the Super Admin has not switched off. */
export function graph(s: WebsiteSeo, blocks: { kind?: 'organization' | 'software' | 'faq' | 'breadcrumbs'; ld: Ld }[]) {
  const on = s.schema ?? {};
  return { '@context': 'https://schema.org', '@graph': blocks.filter((b) => !b.kind || on[b.kind] !== false).map((b) => b.ld) };
}

export const HOME_FAQ = SITE_FAQ;
