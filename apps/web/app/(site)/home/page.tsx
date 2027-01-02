/* eslint-disable @next/next/no-img-element */
import { ArrowRight, Check, Play } from 'lucide-react';
import Link from 'next/link';
import { AccessDemo } from '@/components/site/access';
import { Capabilities } from '@/components/site/capabilities';
import { FlowDemo } from '@/components/site/flow-demo';
import { AddProjectSteps } from '@/components/site/steps';
import { Compare } from '@/components/site/compare';
import { Icon } from '@/components/site/icons';
import { NewsRow } from '@/components/site/news';
import { CtaBand, Faq, Head, JsonLd, Shot } from '@/components/site/parts';
import { Shield } from '@/components/site/shield';
import { Tour } from '@/components/site/tour';
import { TurnWord } from '@/components/site/turn-word';
import { FAMILY, HERO, PLATFORM_SECURITY, RESPONDENT_CHECKS, NOT_YET, RIBBON, SHOT, SITE_FAQ, TEAMS, USPS, WHATS_NEW, type ShotKey } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { altFor, faqLd, graph, organizationLd, pageMetadata, softwareLd, webPageLd, websiteLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['home'];

export async function generateMetadata() {
  return pageMetadata('home', {
    title: TITLE, description: DESC, path: '/home',
    keywords: SITE_PAGES['home'].keywords,
  });
}

const CHECK_GROUPS = ['Before the survey', 'Bots', 'Duplicates', 'Location & browser'] as const;

/** The public SampTrek home page. Signed-out visitors of the application's own address land here (app/(app)/layout.tsx). */
export default async function HomePage() {
  const seo = await websiteSeo();
  const alts = Object.fromEntries((Object.keys(SHOT) as ShotKey[]).map((k) => [k, altFor(seo, k)]));
  const ld = graph(seo, [
    { kind: 'organization', ld: organizationLd(seo) },
    { ld: websiteLd(seo) },
    { ld: webPageLd(seo, '/home', TITLE, DESC) },
    { kind: 'software', ld: softwareLd(seo) },
    { kind: 'faq', ld: faqLd(SITE_FAQ) },
  ]);
  const d = (n: number) => ({ '--d': n }) as React.CSSProperties;

  return (
    <>
      <JsonLd data={ld} />

      {/* 1 · Hero */}
      <section className="hero" aria-labelledby="hero-title">
        <div className="sky" aria-hidden><i /><i /><i /></div>
        <div className="wrap">
          <div className="copy">
            <span className="eyebrow" data-rise style={{ color: 'var(--sun)' }}>{HERO.eyebrow}</span>
            <h1 id="hero-title" data-rise style={d(1)}>Turn every <TurnWord words={HERO.words} /> into <span className="grad">progress.</span></h1>
            <p className="lead" data-rise style={d(2)}>{HERO.text}</p>
            <div className="ctas" data-rise style={d(3)}>
              <Link href="/register" className="btn sun big">Get Started <ArrowRight aria-hidden /></Link>
              <Link href="/platform" className="btn line big"><Play aria-hidden />Explore SampTrek</Link>
            </div>
            <div className="facts" data-rise style={d(4)}>
              {HERO.facts.map((f) => <div key={f.label}><b>{f.n}</b><span>{f.label}</span></div>)}
            </div>
          </div>
          <div className="stage">
            <Shot k="dashboard" alt={alts.dashboard} priority live className="hero-shot" />
          </div>
        </div>
        <div className="glowline" aria-hidden />
      </section>

      {/* 2 · Ribbon of capabilities */}
      <div className="ribbon" aria-label="What SampTrek covers">
        <div className="track">
          <ul>{RIBBON.map((r) => <li key={r}>{r}</li>)}</ul>
          <ul aria-hidden>{RIBBON.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      </div>

      {/* 2b · How a project moves (interactive illustration) */}
      <section className="ch paper" aria-labelledby="flow-title" style={{ paddingBottom: 0 }}>
        <div className="wrap">
          <Head id="flow-title" eyebrow="A project, start to finish" title={<>Watch a project <em className="serif">move</em>.</>}
            text="Every SampTrek project travels the same clear road: draft, test, live, closed, invoiced. Tasks tick off along the way. Click a stage or a task to try it; this one is an illustration." />
          <div data-rise><FlowDemo /></div>
        </div>
      </section>

      {/* 3 · Why SampTrek: the USPs */}
      <section id="why" className="ch paper" aria-labelledby="why-title">
        <div className="wrap">
          <Head id="why-title" eyebrow="Why research teams choose SampTrek" title={<>Built for survey research, <em className="serif">not bent</em> to fit it.</>}
            text="General project tools do not know what a terminate, an over-quota complete or a vendor redirect is. SampTrek does, and that changes every day of fieldwork." />
          <ul className="usps">
            {USPS.map((u, i) => (
              <li key={u.n} className="usp" data-tone={u.tone} data-rise style={d(i % 3)}>
                <span className="n" aria-hidden>{u.n}</span>
                <span className="ic"><Icon name={u.icon} /></span>
                <h3>{u.title}</h3>
                <p>{u.text}</p>
                <span className="proof"><Check aria-hidden />{u.proof}</span>
                <Link href={u.href} className="go" aria-label={`${u.title}: read more`} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 4 · Before / after */}
      <section className="ch dark" aria-labelledby="cmp-title">
        <div className="wrap">
          <Compare>
            <span className="eyebrow" style={{ color: 'var(--sun)' }}>The difference</span>
            <h2 id="cmp-title" style={{ marginTop: 18 }}>From sheets and mails to <em className="serif" style={{ color: 'var(--sun)' }}>one live record</em>.</h2>
            <p className="lead" style={{ marginTop: 18 }}>Flip the switch to see what changes for a project manager when the project lives in SampTrek.</p>
          </Compare>
        </div>
      </section>

      {/* 5 · How anybody adds a project */}
      <section id="how" className="ch paper2" aria-labelledby="how-title">
        <div className="wrap">
          <Head id="how-title" eyebrow="How SampTrek works · nine steps" title={<>From sign-up to a <em className="serif">closed project</em>.</>}
            text="No training course needed. Scroll through the whole journey on real SampTrek screens: create the account, start the project, add the team and tasks, follow it live, and close it." />
          <AddProjectSteps alts={alts} />
        </div>
      </section>

      {/* 5b · Every capability, explained */}
      <section id="capabilities" className="ch paper" aria-labelledby="caps-title">
        <div className="wrap">
          <Head id="caps-title" eyebrow="Platform capabilities" title={<>Thirteen capabilities, <em className="serif">honestly explained</em>.</>}
            text="For each one: what it does, how it works, the problem it solves, the time it saves and why it beats the usual way. Only what is live in SampTrek today." />
          <Capabilities alts={alts} />
          <div className="notyet" data-rise>
            <b>Not in SampTrek yet</b>
            <ul>{NOT_YET.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        </div>
      </section>

      {/* 6 · Security vault */}
      <section id="security" className="ch grapey vault" aria-labelledby="sec-title">
        <div className="wrap">
          <div className="top">
            <Head id="sec-title" eyebrow="Security at every gate" title={<>Bad respondents stop <em className="serif" style={{ color: 'var(--sun)' }}>at the door</em>.</>}
              text="Every respondent passes the checks you switch on, before the client’s survey opens. Your company’s own account is protected just as carefully." />
            <Shield />
          </div>
          <div className="checks" data-rise>
            {CHECK_GROUPS.map((g) => (
              <section key={g} aria-label={g}>
                <h3>{g}</h3>
                <ul>
                  {RESPONDENT_CHECKS.filter((c) => c.group === g).map((c) => (
                    <li key={c.name}><span className="tick" aria-hidden><svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></span><span><b>{c.name}</b><span>{c.text}</span></span></li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="split">
            <Shot k="security" alt={alts.security} path="/projects" />
            <div data-rise>
              <span className="eyebrow" style={{ color: 'var(--sun)' }}>Quality you can prove</span>
              <h3 className="h3big">A quality score from your own respondents</h3>
              <p style={{ color: 'var(--soft)', marginTop: 14 }}>Every client, vendor and project gets a score worked out only from real records, never estimated.</p>
              <div className="score">
                <div className="bar" aria-hidden><span>60% clean traffic</span><span>40% acceptance</span></div>
                <p>Clean traffic is the share of clicks not stopped for quality, duplicates or security. Acceptance is the share of reconciled completes the client approved. No score is shown under 30 clicks.</p>
              </div>
              <Link href="/security" className="txtlink" style={{ marginTop: 26, color: 'var(--sun)' }}>Everything about SampTrek security <ArrowRight aria-hidden /></Link>
            </div>
          </div>
          <div style={{ marginTop: 'clamp(60px, 8vw, 110px)' }}>
            <Head eyebrow="Who sees what" title={<>Access follows <em className="serif" style={{ color: 'var(--sun)' }}>the role</em>.</>} text="Pick a role to see what SampTrek lets that person open. The server checks it on every request, so hiding a menu is never the only protection." />
            <div data-rise><AccessDemo /></div>
          </div>
          <ul className="plat">
            {PLATFORM_SECURITY.map((p, i) => (
              <li key={p.title} data-rise style={d(i % 3)}><span className="i"><Icon name={p.icon} /></span><span><b>{p.title}</b><span>{p.text}</span></span></li>
            ))}
          </ul>
        </div>
      </section>

      {/* 7 · What's new */}
      <section id="new" className="ch sunny" aria-labelledby="new-title">
        <div className="wrap">
          <NewsRow head={<Head id="new-title" eyebrow="New in SampTrek" title={<>Fresh facilities, <em className="serif">already live</em>.</>} />}>
            {WHATS_NEW.map((n) => (
              <article key={n.title}>
                {n.shot ? <div className="pic"><img src={SHOT[n.shot].src} alt={alts[n.shot]} width={1920} height={1200} loading="lazy" decoding="async" /></div> : <div className="pic art" aria-hidden><Icon name={n.icon} /></div>}
                <div className="body">
                  <span className="tag">{n.tag}</span>
                  <h3>{n.title}</h3>
                  <p>{n.text}</p>
                  {n.href && <Link href={n.href} className="txtlink">Learn more <ArrowRight aria-hidden /></Link>}
                </div>
              </article>
            ))}
          </NewsRow>
        </div>
      </section>

      {/* 8 · Product tour */}
      <section id="tour" className="ch dark" aria-labelledby="tour-title">
        <div className="wrap">
          <Head id="tour-title" eyebrow="Take the tour" title={<>Every screen has <em className="serif" style={{ color: 'var(--sun)' }}>its own job</em>.</>}
            text="Real SampTrek screens, filled with an invented company. Pick a tab, or switch between the dark and light look." />
          <Tour alts={alts} />
        </div>
      </section>

      {/* 9 · Who it is for + Samp family */}
      <section className="ch paper" aria-labelledby="teams-title">
        <div className="wrap">
          <Head id="teams-title" eyebrow="Who SampTrek is for" title={<>One workspace, <em className="serif">every role</em>.</>} />
          <ul className="cols4">{TEAMS.map((t, i) => <li key={t.title} data-rise style={d(i)}><span className="i"><Icon name={t.icon} /></span><b>{t.title}</b><span>{t.text}</span></li>)}</ul>
          <div style={{ marginTop: 'clamp(70px, 9vw, 120px)' }}>
            <Head eyebrow="Part of the Samp family" title={<>Connected to the tools <em className="serif">around it</em>.</>} text="SampTrek works with the other Sampledge products, so work moves between them without typing it twice." />
            <ul className="cols4">
              {FAMILY.map((f, i) => (
                <li key={f.key} data-rise style={d(i)}>
                  <span className="i">{f.mark ? <img src={f.mark} alt="" width={30} height={30} loading="lazy" /> : <Icon name="route" />}</span>
                  <b>{f.name}</b><span>{f.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <p style={{ marginTop: 50 }} data-rise><Link href="/features" className="txtlink">See all twelve feature areas <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      {/* 10 · FAQ */}
      <section id="faq" className="ch paper2" aria-labelledby="faq-title">
        <div className="wrap faq">
          <div className="head" data-rise>
            <span className="eyebrow">Questions</span>
            <h2 id="faq-title">Asked <em className="serif">before</em> signing up.</h2>
            <p className="lead">More answers, and a way to reach us, in <Link href="/support" className="txtlink">Help &amp; Support</Link>.</p>
          </div>
          <Faq items={SITE_FAQ} />
        </div>
      </section>

      <CtaBand signup />
    </>
  );
}
