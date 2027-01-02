/* eslint-disable @next/next/no-img-element */
import { Icon } from '@/components/site/icons';
import { CtaBand, Head, JsonLd, PageHero, Shot } from '@/components/site/parts';
import { FAMILY, INDUSTRIES, USE_CASES } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { altFor, breadcrumbLd, graph, organizationLd, pageMetadata, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['about'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'About', path: '/about' }];

export async function generateMetadata() {
  return pageMetadata('about', { title: TITLE, description: DESC, path: '/about', keywords: SITE_PAGES['about'].keywords });
}

export default async function AboutPage() {
  const seo = await websiteSeo();
  return (
    <>
      <JsonLd data={graph(seo, [{ ld: webPageLd(seo, '/about', TITLE, DESC, 'AboutPage') }, { kind: 'organization', ld: organizationLd(seo) }, { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) }])} />
      <PageHero trail={TRAIL} eyebrow="About SampTrek" title={<>Projects on track, <em className="serif" style={{ color: 'var(--sun)' }}>by Sampledge</em>.</>}
        intro="SampTrek is the project management and fieldwork platform of the Sampledge family. It grew out of the daily work of running survey projects: bids, markets, vendors, respondents, quotas, clients and invoices, all moving at once." />
      <section className="ch paper" aria-labelledby="ind-title">
        <div className="wrap">
          <Head id="ind-title" eyebrow="Industry applications" title={<>Where SampTrek <em className="serif">fits</em>.</>} />
          <ul className="cols4">{INDUSTRIES.map((x, i) => <li key={x.name} data-rise style={{ '--d': i } as React.CSSProperties}><span className="i"><Icon name={x.icon} /></span><b>{x.name}</b><span>{x.text}</span></li>)}</ul>
        </div>
      </section>
      <section id="use-cases" className="ch paper2" aria-labelledby="uc-title">
        <div className="wrap">
          <Head id="uc-title" eyebrow="Use cases" title={<>Four projects, <em className="serif">four ways</em>.</>} />
          <div className="cases">
            {USE_CASES.map((u, i) => (
              <article key={u.title} className="case" data-rise>
                <div><span className="mono">Use case {i + 1}</span><h3>{u.title}</h3><p>{u.text}</p></div>
                <Shot k={u.shot} alt={altFor(seo, u.shot)} />
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="ch paper" aria-labelledby="fam-title">
        <div className="wrap">
          <Head id="fam-title" eyebrow="The Samp family" title={<>Built to work <em className="serif">together</em>.</>} />
          <ul className="cols4">{FAMILY.map((f, i) => <li key={f.key} data-rise style={{ '--d': i } as React.CSSProperties}><span className="i">{f.mark ? <img src={f.mark} alt="" width={30} height={30} loading="lazy" /> : <Icon name="route" />}</span><b>{f.name}</b><span>{f.text}</span></li>)}</ul>
        </div>
      </section>
      <CtaBand signup />
    </>
  );
}
