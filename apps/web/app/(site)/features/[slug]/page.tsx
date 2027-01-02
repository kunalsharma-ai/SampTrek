import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CtaBand, Faq, FeatureCards, Head, JsonLd, PageHero, relatedOf, Shot, Ticks } from '@/components/site/parts';
import { FEATURE_PAGES, featureBySlug } from '@/lib/site-content';
import { altFor, breadcrumbLd, faqLd, graph, pageMetadata, serviceLd, webPageLd, websiteSeo } from '@/lib/site-seo';

export const dynamicParams = false;
export function generateStaticParams() { return FEATURE_PAGES.map((f) => ({ slug: f.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const f = featureBySlug((await params).slug);
  if (!f) return {};
  return pageMetadata(`features/${f.slug}`, { title: f.title, description: f.description, keywords: f.keywords, path: `/features/${f.slug}` });
}

/** One feature page (lib/site-content.ts FEATURE_PAGES): H1 with its primary keyword, sections, benefits, FAQ, related links, schema. */
export default async function FeaturePage({ params }: { params: Promise<{ slug: string }> }) {
  const f = featureBySlug((await params).slug);
  if (!f) notFound();
  const seo = await websiteSeo();
  const path = `/features/${f.slug}`;
  const trail = [{ name: 'Home', path: '/home' }, { name: 'Features', path: '/features' }, { name: f.name, path }];
  return (
    <>
      <JsonLd data={graph(seo, [
        { ld: webPageLd(seo, path, f.title, f.description) },
        { ld: serviceLd(seo, path, f.name, f.description) },
        { kind: 'breadcrumbs', ld: breadcrumbLd(seo, trail) },
        { kind: 'faq', ld: faqLd(f.faq) },
      ])} />
      <PageHero trail={trail} eyebrow={f.name} title={f.h1} intro={f.intro} shot={f.shot} alt={altFor(seo, f.shot)} path={path} />

      <section className="ch paper" aria-label={`${f.name} in detail`}>
        <div className="wrap">
          {f.sections.map((s, i) => (
            <div key={s.h} className="fsec" data-rise>
              <h2>{s.h}</h2>
              <div><p>{s.p}</p>{s.points && <Ticks items={s.points} />}{i === 0 && f.shot2 && <Shot k={f.shot2} alt={altFor(seo, f.shot2)} className="mt" />}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="ch sunny" aria-labelledby="benefits-title">
        <div className="wrap">
          <Head id="benefits-title" eyebrow="Benefits" title={<>What changes <em className="serif">for your team</em>.</>} />
          <ul className="pills" data-rise>{f.benefits.map((b) => <li key={b}><ArrowRight aria-hidden />{b}</li>)}</ul>
          <p style={{ marginTop: 30 }} data-rise><b>Who uses it:</b> {f.who.join(', ')}.</p>
        </div>
      </section>

      <section className="ch paper2" aria-labelledby="ffaq-title">
        <div className="wrap faq">
          <div className="head" data-rise><span className="eyebrow">Questions</span><h2 id="ffaq-title">{f.name}: <em className="serif">asked often</em>.</h2><p className="lead">More in <Link href="/support" className="txtlink">Help &amp; Support</Link>.</p></div>
          <Faq items={f.faq} />
        </div>
      </section>

      <section className="ch paper" aria-labelledby="rel-title">
        <div className="wrap">
          <Head id="rel-title" eyebrow="Related features" title={<>Works together <em className="serif">with</em>.</>} />
          <FeatureCards items={relatedOf(f)} />
        </div>
      </section>
      <CtaBand signup />
    </>
  );
}
