import type { MetadataRoute } from 'next';
import { siteUrl, websiteSeo } from '@/lib/site-seo';

/** robots.txt: the website and sign-in pages are open to search engines; the application, portals and links are not. */
export const revalidate = 300;

const APP_PATHS = ['/projects', '/clients', '/vendors', '/monitor', '/reports', '/invoices', '/payables', '/accounting', '/analytics', '/data-processing', '/settings', '/super-admin', '/console', '/tasks', '/chat', '/copilot', '/requests', '/won-bids', '/redirect-health', '/portal', '/portal-access', '/account', '/help', '/live/', '/join/', '/login-as', '/set-password', '/forgot-password', '/sampconnect/', '/mock', '/api/'];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const s = await websiteSeo();
  const base = siteUrl(s);
  return {
    rules: [{ userAgent: '*', allow: ['/home', '/platform', '/features', '/how-it-works', '/security', '/pricing', '/why-samptrek', '/about', '/support', '/login', '/register', '/site/', '/brand/', '/fonts/'], disallow: [...APP_PATHS, ...(s.disallow ?? [])] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
