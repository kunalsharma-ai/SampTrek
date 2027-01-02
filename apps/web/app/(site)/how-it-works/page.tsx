import { CtaBand, Faq, Head, JsonLd, PageHero } from '@/components/site/parts';
import { AddProjectSteps } from '@/components/site/steps';
import { ADD_PROJECT, SHOT, type ShotKey } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { altFor, breadcrumbLd, faqLd, graph, pageMetadata, siteUrl, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['how-it-works'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'How it works', path: '/how-it-works' }];
const FAQ = [
  { q: 'Do I need training to create a project?', a: 'No. The form asks for the project details in order and saves drafts while you type. Help & Support has short guides for every screen.' },
  { q: 'Can I start from an earlier project?', a: 'Yes. Clone it with its vendors, links and quotas, or save it as a template.' },
  { q: 'Can my client follow the project?', a: 'Yes, in the client portal or on a read-only live dashboard link you can revoke at any time.' },
];

export async function generateMetadata() {
  return pageMetadata('how-it-works', { title: TITLE, description: DESC, path: '/how-it-works', keywords: SITE_PAGES['how-it-works'].keywords });
}

export default async function HowPage() {
  const seo = await websiteSeo();
  const base = siteUrl(seo);
  const alts = Object.fromEntries((Object.keys(SHOT) as ShotKey[]).map((k) => [k, altFor(seo, k)]));
  const howTo = { '@type': 'HowTo', name: 'Create and manage a survey project in SampTrek', description: DESC, step: ADD_PROJECT.map((s) => ({ '@type': 'HowToStep', position: Number(s.n), name: s.title, text: s.text, image: `${base}${SHOT[s.shot].src}`, url: `${base}/how-it-works#step-${s.n}` })) };
  return (
    <>
      <JsonLd data={graph(seo, [{ ld: webPageLd(seo, '/how-it-works', TITLE, DESC) }, { ld: howTo }, { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) }, { kind: 'faq', ld: faqLd(FAQ) }])} />
      <PageHero trail={TRAIL} eyebrow="How SampTrek works" title={<>Nine steps from sign-up to a <em className="serif" style={{ color: 'var(--sun)' }}>closed project</em>.</>}
        intro="Follow one project through SampTrek on real screens. Each step is something a first-time user can do on day one." shot="create" alt={alts.create} path="/projects/new" />
      <section className="ch paper2" aria-labelledby="steps-title">
        <div className="wrap">
          <Head id="steps-title" eyebrow="The journey" title={<>Scroll, and the <em className="serif">screen follows</em>.</>} />
          <AddProjectSteps alts={alts} />
        </div>
      </section>
      <section className="ch paper" aria-labelledby="hfaq-title">
        <div className="wrap faq">
          <div className="head" data-rise><span className="eyebrow">Questions</span><h2 id="hfaq-title">Getting <em className="serif">started</em>.</h2></div>
          <Faq items={FAQ} />
        </div>
      </section>
      <CtaBand signup />
    </>
  );
}
