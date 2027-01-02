import type { MetadataRoute } from 'next';
import { ADD_PROJECT, FEATURE_PAGES, SHOT } from '@/lib/site-content';
import { siteUrl, websiteSeo } from '@/lib/site-seo';

/**
 * sitemap.xml with image entries (Google image sitemap extension). New feature pages in lib/site-content.ts are added
 * automatically. Pages can be left out in Super Admin → Website & SEO, and pages marked "noindex" there are left out too.
 */
export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const s = await websiteSeo();
  const base = siteUrl(s);
  const img = (...keys: (keyof typeof SHOT)[]) => keys.map((k) => `${base}${SHOT[k].src}`);
  const updated = new Date('2027-01-02');
  const pages: { key: string; path: string; priority: number; images: string[] }[] = [
    { key: 'home', path: '/home', priority: 1, images: img('dashboard', 'project', 'security', 'marketplace', 'vendor') },
    { key: 'platform', path: '/platform', priority: 0.9, images: img('project', 'board', 'gantt', 'tasks') },
    { key: 'features', path: '/features', priority: 0.9, images: [] },
    ...FEATURE_PAGES.map((f) => ({ key: `features/${f.slug}`, path: `/features/${f.slug}`, priority: 0.8, images: img(f.shot, ...(f.shot2 ? [f.shot2] : [])) })),
    { key: 'how-it-works', path: '/how-it-works', priority: 0.8, images: [...new Set(ADD_PROJECT.map((x) => `${base}${SHOT[x.shot].src}`))] },
    { key: 'security', path: '/security', priority: 0.8, images: img('security', 'privacy') },
    { key: 'pricing', path: '/pricing', priority: 0.8, images: [] },
    { key: 'why-samptrek', path: '/why-samptrek', priority: 0.7, images: [] },
    { key: 'about', path: '/about', priority: 0.6, images: img('project', 'security', 'marketplace', 'invoices') },
    { key: 'support', path: '/support', priority: 0.6, images: [] },
    { key: 'register', path: '/register', priority: 0.5, images: [] },
    { key: 'login', path: '/login', priority: 0.3, images: [] },
  ];
  const skip = new Set(s.sitemapExclude ?? []);
  return pages
    .filter((p) => !skip.has(p.path) && !s.pages?.[p.key]?.noindex)
    .map((p) => ({ url: `${base}${p.path}`, lastModified: updated, changeFrequency: p.priority >= 0.8 ? 'weekly' : 'monthly', priority: p.priority, ...(p.images.length ? { images: p.images } : {}) }));
}
