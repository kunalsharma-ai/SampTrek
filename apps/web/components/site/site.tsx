'use client';
import clsx from 'clsx';
import {
  Activity, ArrowRight, Bell, Bot, Briefcase, Building2, Check, ChevronDown, ChevronLeft, ChevronRight, Database, FlaskConical, FolderKanban,
  Gauge, Globe2, KeyRound, Languages, Layers, Library, LifeBuoy, Link2, Lock, Menu, MessagesSquare, Palette, PieChart, ReceiptText, Route, Send, ShieldCheck,
  Smartphone, Sparkles, Store, Trophy, Truck, Users, Wallet, X, BarChart3, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Art } from '@/components/art';
import { LiveScene } from '@/components/live-scene';
import { ProductLogo } from '@/components/brand-mark';
import { prefersStill } from '@/components/motion';
import { ThemeMenu } from '@/components/shell/theme-menu';
import { get } from '@/lib/api';
import { PRODUCT_ASSETS, usePublicBrand } from '@/lib/branding';
import {
  ACCOUNT_SECURITY, COMPARE, FAMILY, FEATURES, HERO, PROBLEMS, QUALITY_SCORE, RESPONDENT_CHECKS, ROAD, ROAD_FACTS, SCREENS, SITE_FAQ, SITE_NAV, STEPS, STORY_SCREENS, TEAMS, type IconName, type Screen,
} from '@/lib/site-content';

const ICON: Record<IconName, LucideIcon> = {
  trophy: Trophy, globe: Globe2, link: Link2, shield: ShieldCheck, flask: FlaskConical, activity: Activity, pie: PieChart, users: Users, chart: BarChart3,
  receipt: ReceiptText, folder: FolderKanban, route: Route, bell: Bell, lock: Lock, sparkles: Sparkles, messages: MessagesSquare, bot: Bot, store: Store,
  key: KeyRound, palette: Palette, database: Database, phone: Smartphone, languages: Languages, layers: Layers, briefcase: Briefcase, gauge: Gauge,
  wallet: Wallet, building: Building2, truck: Truck, library: Library,
};

interface Registration { open: boolean; trialDays?: number; plans?: { code: string; name: string; description: string | null; priceLabel: string | null }[] }

/** Sections fade and rise in once, when they first scroll into view. */
function useReveal() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.s-rise'));
    if (prefersStill() || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach((e) => io.observe(e));
    // Sections out of view pause their looping animations (data-on is set only while one is near the screen).
    const secs = Array.from(document.querySelectorAll<HTMLElement>('.site section, .site footer'));
    const vis = new IntersectionObserver((list) => list.forEach((x) => x.target.toggleAttribute('data-on', x.isIntersecting)), { rootMargin: '120px' });
    secs.forEach((e) => vis.observe(e));
    return () => { io.disconnect(); vis.disconnect(); };
  }, []);
}

/** Moves to the next item by itself, unless the person chose one, motion is reduced or the tab is hidden. */
function useAutoStep(count: number, ms: number) {
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || prefersStill()) return;
    const t = setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % count); }, ms);
    return () => clearInterval(t);
  }, [count, ms, held]);
  const pick = useCallback((n: number) => { setHeld(true); setI(((n % count) + count) % count); }, [count]);
  return [i, pick, held] as const;
}

function Head({ eyebrow, title, text, center }: { eyebrow: string; title: string; text?: string; center?: boolean }) {
  return (
    <div className={clsx('s-head s-rise', center && 'center')}>
      <span className="s-eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}

/** A browser window around a real screen of SampTrek. */
function Window({ title, src, alt, eager }: { title: string; src: string; alt: string; eager?: boolean }) {
  return (
    <figure className="s-window">
      <div className="bar" aria-hidden><i /><i /><i /><span>{title}</span></div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} width={1440} height={900} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    </figure>
  );
}

function Header({ signup }: { signup: boolean }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on(); window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <header className={clsx('s-header', scrolled && 'scrolled')}>
      <div className="s-wrap row">
        <Link href="/home" className="logo" aria-label="SampTrek home"><ProductLogo className="h-11" /></Link>
        <nav className="links" aria-label="Website">{SITE_NAV.map((n) => <a key={n.href} href={n.href}>{n.label}</a>)}<Link href="/support">Help</Link></nav>
        <div className="tools">
          <ThemeMenu showStudio={false} />
          <Link href="/login" className="s-btn ghost sm">Sign in</Link>
          {signup && <Link href="/register" className="s-btn main sm">Create account</Link>}
          <button type="button" className="burger" aria-expanded={open} aria-controls="s-mobile" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        </div>
      </div>
      <nav id="s-mobile" className={clsx('mobile', open && 'open')} aria-label="Website" inert={!open}>
        {SITE_NAV.map((n) => <a key={n.href} href={n.href} onClick={() => setOpen(false)}>{n.label}</a>)}
        <Link href="/support">Help & Support</Link>
        <Link href="/login" className="s-btn ghost">Sign in</Link>
        {signup && <Link href="/register" className="s-btn main">Create account</Link>}
      </nav>
    </header>
  );
}

const WEEK = [34, 48, 44, 62, 58, 79, 92];
function Hero({ signup }: { signup: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const onMove = (e: React.MouseEvent) => {
    if (prefersStill() || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    stage.current.style.setProperty('--rx', `${((e.clientY - r.top) / r.height - 0.5) * -6}deg`);
    stage.current.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 8}deg`);
  };
  const reset = () => { stage.current?.style.setProperty('--rx', '0deg'); stage.current?.style.setProperty('--ry', '0deg'); };
  return (
    <section className="s-hero" aria-labelledby="s-hero-title">
      <div className="s-glow" aria-hidden />
      <div className="s-wrap grid">
        <div className="copy">
          <span className="s-eyebrow">{HERO.eyebrow}</span>
          <h1 id="s-hero-title">{HERO.lines.map((l, i) => <span key={l} style={{ animationDelay: `${120 + i * 140}ms` }} className={i === HERO.lines.length - 1 ? 'hot' : ''}>{l} </span>)}</h1>
          <p>{HERO.text}</p>
          <div className="s-buttons">
            {signup ? <Link href="/register" className="s-btn main big">Create account <ArrowRight className="h-4 w-4" /></Link> : <Link href="/support#contact" className="s-btn main big">Ask for access <ArrowRight className="h-4 w-4" /></Link>}
            <Link href="/login" className="s-btn ghost big">Sign in</Link>
            <a href="#features" className="s-btn ghost big">Explore features</a>
          </div>
          <ul className="facts">{HERO.facts.map((f) => <li key={f}><Check className="h-4 w-4" aria-hidden />{f}</li>)}</ul>
        </div>
        <div className="stage" ref={stage} onMouseMove={onMove} onMouseLeave={reset}>
          <div className="screen"><Window title="Dashboard" src="/site/screens/dashboard.webp" alt="The SampTrek dashboard, filled with an invented company" eager /></div>
          <div className="island"><LiveScene kind="ops" className="ls-card" /></div>
          <div className="float b" aria-hidden><small>Completes this week</small><div className="bars">{WEEK.map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${600 + i * 80}ms` }} />)}</div></div>
        </div>
      </div>
    </section>
  );
}

function Road() {
  return (
    <section className="s-road" aria-label="A project from won bid to invoice">
      <div className="s-wrap">
        <div className="way s-rise" aria-hidden>
          <span className="track"><i /></span>
          {ROAD.map((w, i) => <span key={w} className="st" style={{ animationDelay: `${i * 1.2}s` }}><b />{w}</span>)}
        </div>
        <dl className="s-rise">{ROAD_FACTS.map((f) => <div key={f.title}><dt>{f.title}</dt><dd>{f.text}</dd></div>)}</dl>
      </div>
    </section>
  );
}

function Showcase() {
  const [i, pick, held] = useAutoStep(SCREENS.length, 6500);
  const tabs = useRef<HTMLDivElement>(null);
  const s: Screen = SCREENS[i];
  // Keep the active tab in view by scrolling the tab strip sideways only, never the page.
  useEffect(() => {
    const strip = tabs.current;
    const el = strip?.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (!strip || !el || strip.scrollWidth <= strip.clientWidth) return;
    const at = strip.scrollLeft + el.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    strip.scrollTo({ left: at - (strip.clientWidth - el.offsetWidth) / 2, behavior: prefersStill() ? 'auto' : 'smooth' });
  }, [i]);
  return (
    <section className="s-sec" id="product">
      <div className="s-wrap">
        <Head eyebrow="The product" title="See the work, not a drawing of it" text="These are screens of SampTrek itself, filled with an invented company. Choose one and look around." center />
        <div className="s-tabs s-rise" role="tablist" aria-label="Screens" ref={tabs}>
          {SCREENS.map((x, n) => <button key={x.key} data-i={n} role="tab" aria-selected={n === i} aria-controls="s-show" onClick={() => pick(n)} className={clsx(n === i && 'on')}>{x.tab}{n === i && !held && <span className="prog" aria-hidden />}</button>)}
        </div>
        <div className="s-show s-rise" id="s-show" role="tabpanel" aria-live="polite">
          <div key={s.key} className="pic"><Window title={s.title} src={s.image} alt={`${s.title} in SampTrek, filled with an invented company`} /></div>
          <div key={`${s.key}-t`} className="txt">
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            <ul>{s.points.map((p) => <li key={p}><Check className="h-4 w-4" aria-hidden />{p}</li>)}</ul>
            <small>Used by: {s.who}</small>
            <div className="pager">
              <button type="button" onClick={() => pick(i - 1)} aria-label="Previous screen"><ChevronLeft className="h-5 w-5" /></button>
              <span>{i + 1} / {SCREENS.length}</span>
              <button type="button" onClick={() => pick(i + 1)} aria-label="Next screen"><ChevronRight className="h-5 w-5" /></button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The three story dashboards (client, vendor, project), real screens with an invented company. */
function Dashboards() {
  const [i, pick, held] = useAutoStep(STORY_SCREENS.length, 7000);
  const s = STORY_SCREENS[i];
  return (
    <section className="s-sec tint" id="dashboards">
      <div className="s-wrap">
        <Head eyebrow="Dashboards" title="Dashboards that tell the whole story" text="Open any client, vendor or project and its story is on one page, worked out from its own records." center />
        <div className="s-dash">
          <div className="s-dash-tabs s-rise" role="tablist" aria-label="Dashboards">
            {STORY_SCREENS.map((x, n) => (
              <button key={x.key} role="tab" aria-selected={n === i} aria-controls="s-dash-panel" onClick={() => pick(n)} className={clsx(n === i && 'on')}>
                <b>{x.tab}</b><span>{x.title}</span>{n === i && !held && <i className="prog" aria-hidden />}
              </button>
            ))}
          </div>
          <div className="s-dash-panel s-rise" id="s-dash-panel" role="tabpanel" aria-live="polite">
            <div key={s.key} className="pic"><Window title={s.tab} src={s.image} alt={`${s.tab} in SampTrek, filled with an invented company`} /></div>
            <div key={`${s.key}-t`} className="txt">
              <p>{s.text}</p>
              <ul>{s.points.map((p) => <li key={p}><Check className="h-4 w-4" aria-hidden />{p}</li>)}</ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Quality and security, only what SampTrek does today. No certifications are claimed. */
function Trust() {
  return (
    <section className="s-sec night" id="security">
      <div className="s-wrap">
        <Head eyebrow="Quality and security" title="Clean respondents in, your data kept safe" text="What SampTrek checks and protects today. We list features, not badges: SampTrek holds no third-party certification." center />
        <div className="s-trust">
          <article className="s-trust-card s-rise">
            <h3><ShieldCheck className="h-5 w-5" aria-hidden />Checks at the respondent gate</h3>
            <p>Each project switches on the checks it needs. A respondent who fails one goes to its redirect and never reaches the survey.</p>
            <ul className="s-checks" aria-label="Respondent checks">{RESPONDENT_CHECKS.map((c, n) => <li key={c} style={{ animationDelay: `${n * 0.35}s` }}><Check className="h-3.5 w-3.5" aria-hidden />{c}</li>)}</ul>
          </article>
          <article className="s-trust-card s-rise" style={{ transitionDelay: '90ms' }}>
            <h3><Gauge className="h-5 w-5" aria-hidden />{QUALITY_SCORE.title}</h3>
            <p>{QUALITY_SCORE.text}</p>
            <div className="s-score">
              {QUALITY_SCORE.parts.map((q) => <div key={q.label}><b>{q.weight}</b><span><strong>{q.label}</strong>{q.text}</span></div>)}
            </div>
            <small>{QUALITY_SCORE.note}</small>
          </article>
        </div>
        <div className="s-grid s-sec-grid">
          {ACCOUNT_SECURITY.map((f, n) => {
            const I = ICON[f.icon];
            return <article key={f.title} className="s-card s-rise" style={{ transitionDelay: `${(n % 3) * 70}ms` }}><span className="ic"><I className="h-5 w-5" aria-hidden /></span><h3>{f.title}</h3><p>{f.text}</p></article>;
          })}
        </div>
      </div>
    </section>
  );
}

function Problems() {
  return (
    <section className="s-sec">
      <div className="s-wrap">
        <Head eyebrow="Why SampTrek" title="The problems it takes off your desk" text="Projects rarely fail on the survey itself. They fail because a link went to the wrong vendor, a quota overfilled or nobody saw the margin drop." />
        <div className="s-problems">
          {PROBLEMS.map((p, n) => (
            <article key={p.title} className="s-rise" style={{ transitionDelay: `${(n % 2) * 80}ms` }}>
              <Art name={p.art} className="art" />
              <div>
                <h3>{p.title}</h3>
                <p className="was"><X aria-hidden /><span><span className="sr-only">Without SampTrek: </span>{p.was}</span></p>
                <p className="now"><Check aria-hidden /><span><span className="sr-only">With SampTrek: </span>{p.now}</span></p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Workflow() {
  const [i, pick] = useAutoStep(STEPS.length, 5200);
  const s = STEPS[i];
  const Icon = ICON[s.icon];
  return (
    <section className="s-sec night" id="how">
      <div className="s-wrap">
        <Head eyebrow="How it works" title="Follow one project from won bid to invoice" text={`${STEPS.length} steps, one record. Choose a step to see what happens there.`} />
        <div className="s-flow s-rise">
          <ol className="steps" aria-label="Steps">
            {STEPS.map((x, n) => {
              const I = ICON[x.icon];
              return <li key={x.key}><button type="button" onClick={() => pick(n)} aria-current={n === i ? 'step' : undefined} className={clsx(n === i && 'on', n < i && 'done')}><span className="dot"><I className="h-4 w-4" aria-hidden /></span>{x.title}</button></li>;
            })}
          </ol>
          <div className="card" aria-live="polite">
            <div key={s.key} className="in">
              <span className="s-eyebrow">Step {i + 1} of {STEPS.length}</span>
              <h3><span className="ic"><Icon className="h-5 w-5" aria-hidden /></span>{s.title}</h3>
              <p>{s.text}</p>
              <ul>{s.points.map((p) => <li key={p}><Check className="h-4 w-4" aria-hidden />{p}</li>)}</ul>
              <small>{s.who}</small>
              <Window title={s.title} src={s.image} alt={`${s.title}: a SampTrek screen, filled with an invented company`} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section className="s-sec" id="features">
      <div className="s-wrap">
        <Head eyebrow="Features" title="Everything a fieldwork team does in a day" text="Only features that are live today are listed here." />
        <div className="s-grid">
          {FEATURES.map((f, n) => {
            const I = ICON[f.icon];
            return <article key={f.title} className="s-card s-rise" style={{ transitionDelay: `${(n % 3) * 70}ms` }}><span className="ic"><I className="h-5 w-5" aria-hidden /></span><h3>{f.title}</h3><p>{f.text}</p></article>;
          })}
        </div>
      </div>
    </section>
  );
}

function Compare() {
  return (
    <section className="s-sec tint">
      <div className="s-wrap">
        <Head eyebrow="Before and after" title="What changes on the first day" center />
        <div className="s-compare s-rise" role="table" aria-label="Before and after SampTrek">
          <div role="row" className="h"><span role="columnheader">Your work</span><span role="columnheader">Sheets and mailboxes</span><span role="columnheader">With SampTrek</span></div>
          {COMPARE.map((c) => <div role="row" key={c.title}><b role="rowheader">{c.title}</b><span role="cell"><X aria-hidden />{c.before}</span><span role="cell" className="new"><Check aria-hidden />{c.after}</span></div>)}
        </div>
      </div>
    </section>
  );
}

function Family() {
  return (
    <section className="s-sec">
      <div className="s-wrap">
        <Head eyebrow="The Samp family" title="Connected where the work continues" text="SampTrek works on its own. When your company also uses the other Samp applications, bids, chats and audiences move on without typing them again." />
        <div className="s-family s-rise">
          <div className="hub" aria-hidden><span className="ring" /><span className="ring two" /><span className="ring three" />{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/brand/samptrek-icon.svg" alt="" width={96} height={96} /></div>
          <ul>{FAMILY.map((f) => <li key={f.key}>{f.mark ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={f.mark} alt="" width={48} height={48} /> : <span className="mk"><Send className="h-5 w-5" /></span>}<div><b>{f.name}</b><p>{f.text}</p></div></li>)}</ul>
        </div>
      </div>
    </section>
  );
}

function Teams() {
  return (
    <section className="s-sec" id="teams">
      <div className="s-wrap">
        <Head eyebrow="Who it is for" title="Built for teams that live in the field" />
        <div className="s-teams s-rise">
          {TEAMS.map((t) => { const I = ICON[t.icon]; return <div key={t.title}><I className="h-5 w-5" aria-hidden /><b>{t.title}</b><span>{t.text}</span></div>; })}
        </div>
      </div>
    </section>
  );
}

function Plans({ reg }: { reg: Registration | null }) {
  const plans = reg?.open ? (reg.plans ?? []) : [];
  return (
    <section className="s-sec tint" id="plans">
      <div className="s-wrap">
        <Head eyebrow="Plans" title="Start small, grow with your projects" text={reg?.open && reg.trialDays ? `New workspaces start with a ${reg.trialDays}-day trial after approval.` : 'Plans decide the features, people and limits of your workspace.'} center />
        <div className="s-plans s-rise">
          {plans.map((p) => (
            <article key={p.code} className="plan">
              <h3>{p.name}</h3>
              {p.description && <p>{p.description}</p>}
              {p.priceLabel && <div className="price">{p.priceLabel}</div>}
              <Link href={`/register?plan=${encodeURIComponent(p.code)}`} className="s-btn main">Create account</Link>
            </article>
          ))}
          <article className="plan ask">
            <Art name="team" className="art" />
            <h3>{plans.length ? 'Need something else?' : 'Get SampTrek for your company'}</h3>
            <p>{plans.length ? 'More people, more projects or other features: tell us how you work and we make a plan for you.' : reg?.open ? 'Create your company account in three short steps. We approve new workspaces quickly.' : 'Tell us about your company and how you work, and we set up your workspace.'}</p>
            {reg?.open && !plans.length && <Link href="/register" className="s-btn main">Create account</Link>}
            <Link href="/support#contact" className="s-btn ghost">Contact us</Link>
          </article>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="s-sec" id="faq">
      <div className="s-wrap narrow">
        <Head eyebrow="Questions" title="Good to know before you start" />
        <div className="s-faq s-rise">
          {SITE_FAQ.map((f, n) => (
            <div key={f.q} className={clsx('q', open === n && 'open')}>
              <button type="button" aria-expanded={open === n} aria-controls={`faq-${n}`} id={`faq-b-${n}`} onClick={() => setOpen(open === n ? null : n)}>{f.q}<ChevronDown className="h-4 w-4" aria-hidden /></button>
              <div id={`faq-${n}`} role="region" aria-labelledby={`faq-b-${n}`} className="a" inert={open !== n}><div><p>{f.a}</p></div></div>
            </div>
          ))}
        </div>
        <div className="s-buttons s-rise"><Link href="/support" className="s-btn ghost">All questions</Link><Link href="/support#contact" className="s-link">Contact support <ArrowRight className="h-4 w-4" /></Link></div>
      </div>
    </section>
  );
}

function Closing({ signup }: { signup: boolean }) {
  return (
    <section className="s-closing">
      <div className="s-wrap">
        <div className="in s-rise">
          <div>
            <h2>Your next project is ready to go live</h2>
            <p>Give it a home. Create your company account, or sign in and pick up where you left off.</p>
            <div className="s-buttons">
              {signup ? <Link href="/register" className="s-btn white big">Create account <ArrowRight className="h-4 w-4" /></Link> : <Link href="/support#contact" className="s-btn white big">Ask for access <ArrowRight className="h-4 w-4" /></Link>}
              <Link href="/login" className="s-btn glass big">Sign in</Link>
            </div>
          </div>
          <Art name="trophy" className="art" />
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="s-footer">
      <div className="s-wrap">
        <div className="top">
          <div className="about">
            {/* eslint-disable-next-line @next/next/no-img-element */}<img src={PRODUCT_ASSETS.logoForDark} alt="SampTrek. Projects on track. by Sampledge" className="h-12 w-auto" />
            <p>Research project and fieldwork management for teams that run surveys in many countries. Part of the Samp family of applications by Sampledge.</p>
            <div className="family">{/* eslint-disable @next/next/no-img-element */}<img src="/brand/samptrek-icon.svg" alt="SampTrek" width={36} height={36} />{FAMILY.filter((f) => f.mark).map((f) => <img key={f.key} src={f.mark} alt={f.name} width={36} height={36} />)}{/* eslint-enable @next/next/no-img-element */}</div>
          </div>
          <nav aria-label="Product"><h2>Product</h2><a href="#product">Screens</a><a href="#features">Features</a><a href="#how">How it works</a><a href="#plans">Plans</a></nav>
          <nav aria-label="Support"><h2>Support</h2><Link href="/support">Help Centre</Link><Link href="/support#contact">Contact support</Link><Link href="/status">System status</Link><Link href="/login">Sign in</Link></nav>
          <nav aria-label="Company"><h2>Company</h2><span className="by">A product of</span>{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/brand/sampledge-logo-on-dark.svg" alt="Sampledge" className="sampledge" width={140} height={28} /></nav>
        </div>
        <div className="low"><span>© {new Date().getFullYear()} Sampledge. SampTrek is a Sampledge product.</span><Link href="/support" className="help"><LifeBuoy className="h-4 w-4" aria-hidden />Help & Support</Link></div>
      </div>
    </footer>
  );
}

/**
 * The public SampTrek website (docs/WEBSITE.md): what SampTrek is and does, with real screens, animated emblems and
 * light motion that stops for reduced motion. "Create account" shows only while registration is open. A white-
 * labelled address never shows this page; it goes to its own sign-in.
 */
export function SiteHome() {
  const brand = usePublicBrand();
  const [reg, setReg] = useState<Registration | null>(null);
  useReveal();
  useEffect(() => { get<Registration>('/public/register').then(setReg).catch(() => setReg({ open: false })); }, []);
  useEffect(() => { if (brand && !brand.default && brand.custom) window.location.replace('/login'); }, [brand]);
  const signup = !!reg?.open;
  return (
    <div className="site">
      <a href="#s-main" className="s-skip">Skip to the content</a>
      <Header signup={signup} />
      <main id="s-main">
        <Hero signup={signup} />
        <Road />
        <Showcase />
        <Dashboards />
        <Problems />
        <Workflow />
        <Features />
        <Trust />
        <Compare />
        <Family />
        <Teams />
        <Plans reg={reg} />
        <Faq />
        <Closing signup={signup} />
      </main>
      <Footer />
    </div>
  );
}
