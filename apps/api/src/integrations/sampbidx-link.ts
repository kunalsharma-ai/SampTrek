/** Where SampTrek's "New bid" opens SampBidx (docs/SAMPBIDX_INTEGRATION.md). */
/** An http(s) site address without a trailing slash, or null. */
export function cleanSiteUrl(v: string | null | undefined): string | null {
  const t = v?.trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** SampBidx serves its API under /api on the same address as its app, so the events URL names the site. */
export function sampbidxSiteFromEventsUrl(v: string | null | undefined): string | null {
  const t = v?.trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const i = u.pathname.indexOf('/api/');
    return cleanSiteUrl(u.origin + (i > 0 ? u.pathname.slice(0, i) : ''));
  } catch {
    return null;
  }
}
