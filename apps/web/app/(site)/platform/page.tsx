import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Capabilities } from '@/components/site/capabilities';
import { FlowDemo } from '@/components/site/flow-demo';
import { CtaBand, Head, JsonLd, PageHero, Shot } from '@/components/site/parts';
import { Tour } from '@/components/site/tour';
import { CAPABILITIES, NOT_YET, SHOT, type ShotKey } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { altFor, breadcrumbLd, graph, pageMetadata, softwareLd, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['platform'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'Platform', path: '/platform' }];

export async function generateMetadata() {
  return pageMetadata('platform', { title: TITLE, description: DESC, path: '/platform', keywords: SITE_PAGES['platform'].keywords });
}

/** Platform overview: every live capability in detail (the five answers), views and the tour. */
export default async function PlatformPage() {
  const seo = await websiteSeo();
  const alts = Object.fromEntries((Object.keys(SHOT) as ShotKey[]).map((k) => [k, altFor(seo, k)]));
  return (
    <>
      <JsonLd data={graph(seo, [{ ld: webPageLd(seo, '/platform', TITLE, DESC) }, { kind: 'software', ld: softwareLd(seo) }, { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) }])} />
      <PageHero trail={TRAIL} eyebrow="Platform overview" title={<>One workspace for the <em className="serif" style={{ color: 'var(--sun)' }}>whole project</em>.</>}
        intro="Projects, tasks, team, files, live fieldwork, reports and money share one record in SampTrek. Explore each capability below, on real screens." shot="project" alt={alts.project} path="/projects" />

      <section className="ch paper" aria-labelledby="flow2-title">
        <div className="wrap">
          <Head id="flow2-title" eyebrow="The project road" title={<>Draft to invoiced, <em className="serif">in plain sight</em>.</>} text="An illustration of how a project and its tasks move. Click a stage or a task." />
          <div data-rise><FlowDemo /></div>
        </div>
      </section>

      <section className="ch paper2" aria-labelledby="caps2-title">
        <div className="wrap">
          <Head id="caps2-title" eyebrow="Capabilities" title={<>What SampTrek does, <em className="serif">one by one</em>.</>} />
          <Capabilities alts={alts} />
        </div>
      </section>

      <section className="ch paper" aria-labelledby="all-title">
        <div className="wrap">
          <Head id="all-title" eyebrow="At a glance" title={<>All thirteen, <em className="serif">side by side</em>.</>} />
          {CAPABILITIES.map((c) => (
            <article key={c.key} className="fsec" data-rise>
              <div><h2 style={{ fontSize: 'clamp(1.4rem, 2.4vw, 2rem)' }}>{c.name}</h2>{c.href && <Link href={c.href} className="txtlink mt">Read more <ArrowRight aria-hidden /></Link>}</div>
              <div><p><b>What it does.</b> {c.what}</p><p className="mt0"><b>How it works.</b> {c.how}</p><p className="mt0"><b>Problem it solves.</b> {c.problem} <b>Time it saves.</b> {c.productivity}</p><p className="mt0"><b>Why it is better.</b> {c.better}</p></div>
            </article>
          ))}
          <div className="notyet" data-rise><b>Not in SampTrek yet</b><ul>{NOT_YET.map((n) => <li key={n}>{n}</li>)}</ul></div>
        </div>
      </section>

      <section className="ch dark" aria-labelledby="tour2-title">
        <div className="wrap">
          <Head id="tour2-title" eyebrow="Tour" title={<>See the <em className="serif" style={{ color: 'var(--sun)' }}>real screens</em>.</>} />
          <Tour alts={alts} />
        </div>
      </section>
      <section className="ch paper" aria-label="Kanban board">
        <div className="wrap"><Shot k="board" alt={alts.board} path="/projects/board" caption="The Kanban project board: every project by stage, from setup and QA testing to in field, closed and invoiced. Open a card to work on the project." /></div>
      </section>
      <CtaBand signup />
    </>
  );
}
