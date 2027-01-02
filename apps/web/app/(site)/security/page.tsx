import { CheckCircle2 } from 'lucide-react';
import { AccessDemo } from '@/components/site/access';
import { Icon } from '@/components/site/icons';
import { CtaBand, Faq, Head, JsonLd, PageHero, Shot } from '@/components/site/parts';
import { Shield } from '@/components/site/shield';
import { PLATFORM_SECURITY, RESPONDENT_CHECKS } from '@/lib/site-content';
import { SITE_PAGES } from '@/lib/site-pages';
import { altFor, breadcrumbLd, faqLd, graph, pageMetadata, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['security'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'Security', path: '/security' }];
const GROUPS = ['Before the survey', 'Bots', 'Duplicates', 'Location & browser'] as const;

const FAQ = [
  { q: 'How does SampTrek keep my account safe?', a: 'Passwords are stored only as bcrypt hashes. Sessions live in secure, http-only cookies that expire, two-step sign-in can be required for every staff member, and too many wrong codes lock the step for a while. Changing a password or deactivating a person ends their sessions everywhere.' },
  { q: 'Which data is encrypted?', a: 'Integration keys and secrets and two-step sign-in secrets are stored encrypted with AES-256-GCM, and database backups are encrypted the same way when the Super Admin sets a backup passphrase. Use HTTPS for your SampTrek address so traffic is encrypted in transit.' },
  { q: 'Does SampTrek have security certifications?', a: 'SampTrek does not claim any certification. This page describes the protections that are built into the product.' },
  { q: 'Can a client see another client’s projects?', a: 'No. Client and vendor users only reach their own records, and the server checks this on every request.' },
];

export async function generateMetadata() {
  return pageMetadata('security', { title: TITLE, description: DESC, path: '/security', keywords: SITE_PAGES['security'].keywords });
}

export default async function SecurityPage() {
  const seo = await websiteSeo();
  return (
    <>
      <JsonLd data={graph(seo, [{ ld: webPageLd(seo, '/security', TITLE, DESC) }, { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) }, { kind: 'faq', ld: faqLd(FAQ) }])} />
      <PageHero trail={TRAIL} eyebrow="Security, privacy & data protection" glow="rgb(0 224 189 / 0.55)"
        title={<>Security is not a setting. <em className="serif" style={{ color: 'var(--sun)' }}>It is the gate.</em></>}
        intro="SampTrek protects two things: the quality of every respondent who enters a survey, and the company account that runs it. Here is exactly what is built in, and nothing that is not." shot="security" alt={altFor(seo, 'security')} path="/projects" />

      <section className="ch grapey vault" aria-labelledby="rc-title">
        <div className="wrap">
          <div className="top">
            <Head id="rc-title" eyebrow="Respondent security" title={<>15 checks, <em className="serif" style={{ color: 'var(--sun)' }}>switched on per project</em>.</>} text="Every respondent passes the checks a project needs before the client’s survey opens. Test links run every check but never block the tester." />
            <Shield />
          </div>
          <div className="checks" data-rise>
            {GROUPS.map((g) => (
              <section key={g} aria-label={g}><h3>{g}</h3><ul>{RESPONDENT_CHECKS.filter((c) => c.group === g).map((c) => <li key={c.name}><span className="tick" aria-hidden><svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></span><span><b>{c.name}</b><span>{c.text}</span></span></li>)}</ul></section>
            ))}
          </div>
          <div style={{ marginTop: 'clamp(60px, 8vw, 110px)' }}>
            <Head eyebrow="Role-based access" title={<>Everyone sees <em className="serif" style={{ color: 'var(--sun)' }}>only their part</em>.</>} text="Staff roles, client users and vendor users each get their own slice of the workspace, and features follow the company’s plan." />
            <div data-rise><AccessDemo /></div>
          </div>
          <ul className="plat">{PLATFORM_SECURITY.map((p, i) => <li key={p.title} data-rise style={{ '--d': i % 3 } as React.CSSProperties}><span className="i"><Icon name={p.icon} /></span><span><b>{p.title}</b><span>{p.text}</span></span></li>)}</ul>
        </div>
      </section>

      <section className="ch paper" aria-labelledby="priv-title">
        <div className="wrap">
          <div className="fsec" style={{ borderTop: 0 }}>
            <div data-rise>
              <span className="eyebrow">Privacy</span>
              <h2 id="priv-title" style={{ marginTop: 16 }}>Respondent privacy, <em className="serif">by the day count you choose</em>.</h2>
              <p style={{ marginTop: 18 }}>Anonymise respondents and clear event logs after a set number of days, show consent notices per market, and erase a person by panel ID when they ask.</p>
              <ul className="pills" style={{ marginTop: 24 }}>{['Retention in days', 'Consent per market', 'Erasure by panel ID', 'Audit history'].map((x) => <li key={x}><CheckCircle2 aria-hidden />{x}</li>)}</ul>
            </div>
            <Shot k="privacy" alt={altFor(seo, 'privacy')} path="/settings" />
          </div>
        </div>
      </section>

      <section className="ch paper2" aria-labelledby="sfaq-title">
        <div className="wrap faq">
          <div className="head" data-rise><span className="eyebrow">Questions</span><h2 id="sfaq-title">Security, <em className="serif">answered plainly</em>.</h2></div>
          <Faq items={FAQ} />
        </div>
      </section>
      <CtaBand signup />
    </>
  );
}
