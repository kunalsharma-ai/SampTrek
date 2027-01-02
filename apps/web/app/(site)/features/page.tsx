import { CtaBand, FeatureCards, JsonLd, PageHero } from '@/components/site/parts';
import { FEATURE_PAGES } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { breadcrumbLd, graph, pageMetadata, siteUrl, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['features'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'Features', path: '/features' }];

export async function generateMetadata() {
  return pageMetadata('features', { title: TITLE, description: DESC, path: '/features', keywords: SITE_PAGES['features'].keywords });
}

export default async function FeaturesPage() {
  const seo = await websiteSeo();
  return (
    <>
      <JsonLd data={graph(seo, [
        { ld: { ...webPageLd(seo, '/features', TITLE, DESC, 'CollectionPage'), hasPart: FEATURE_PAGES.map((f) => ({ '@type': 'WebPage', name: f.name, url: `${siteUrl(seo)}/features/${f.slug}` })) } },
        { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) },
      ])} />
      <PageHero trail={TRAIL} eyebrow="Features & capabilities" title={<>Everything a research project needs, <em className="serif" style={{ color: 'var(--sun)' }}>in one place</em>.</>}
        intro="Twelve feature areas, each with its own page: what it does, how it works, who uses it and the questions people ask. All of them are live in SampTrek today." />
      <section className="ch paper" aria-label="All feature areas">
        <div className="wrap"><FeatureCards items={FEATURE_PAGES} level="h2" /></div>
      </section>
      <CtaBand signup />
    </>
  );
}
