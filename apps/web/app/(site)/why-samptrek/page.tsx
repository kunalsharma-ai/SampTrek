import { Compare } from '@/components/site/compare';
import { Icon } from '@/components/site/icons';
import { CtaBand, Head, JsonLd, PageHero } from '@/components/site/parts';
import { USPS, WHY } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { breadcrumbLd, graph, pageMetadata, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['why-samptrek'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'Why SampTrek', path: '/why-samptrek' }];

export async function generateMetadata() {
  return pageMetadata('why-samptrek', { title: TITLE, description: DESC, path: '/why-samptrek', keywords: SITE_PAGES['why-samptrek'].keywords });
}

export default async function WhyPage() {
  const seo = await websiteSeo();
  return (
    <>
      <JsonLd data={graph(seo, [{ ld: webPageLd(seo, '/why-samptrek', TITLE, DESC) }, { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) }])} />
      <PageHero trail={TRAIL} eyebrow="Why choose SampTrek" title={<>Less chasing. <em className="serif" style={{ color: 'var(--sun)' }}>More progress.</em></>}
        intro="Research projects are usually run across spreadsheets, mail threads, a panel portal and an accounting file. SampTrek replaces the gaps between them with one live record. No invented statistics here: just what changes." />
      <section className="ch dark" aria-labelledby="cmp2-title">
        <div className="wrap">
          <Compare>
            <span className="eyebrow" style={{ color: 'var(--sun)' }}>Conventional way vs SampTrek</span>
            <h2 id="cmp2-title" style={{ marginTop: 18 }}>The same project, <em className="serif" style={{ color: 'var(--sun)' }}>two ways</em>.</h2>
            <p className="lead" style={{ marginTop: 18 }}>Flip the switch. We compare with the usual way of working, never with a named product.</p>
          </Compare>
        </div>
      </section>
      <section className="ch paper" aria-labelledby="ten-title">
        <div className="wrap">
          <Head id="ten-title" eyebrow="Ten reasons" title={<>What teams <em className="serif">gain</em>.</>} />
          <ol className="why10">
            {WHY.map((w, i) => (
              <li key={w.title} data-rise style={{ '--d': i % 5 } as React.CSSProperties}>
                <span className="k mono">{String(i + 1).padStart(2, '0')}</span><span className="i"><Icon name={w.icon} /></span>
                <h3>{w.title}</h3><p>{w.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="ch sunny" aria-labelledby="usp2-title">
        <div className="wrap">
          <Head id="usp2-title" eyebrow="What only SampTrek does" title={<>Made for <em className="serif">survey research</em>.</>} />
          <ul className="uspline">{USPS.map((u) => <li key={u.n} data-rise><span className="mono">{u.n}</span><b>{u.title}</b><span>{u.text}</span></li>)}</ul>
        </div>
      </section>
      <CtaBand signup />
    </>
  );
}
