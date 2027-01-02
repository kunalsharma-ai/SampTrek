/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { FEATURE_PAGES } from '@/lib/site-content';

/** Website footer: links to every feature page (internal linking), company and help pages. */
export function SiteFooter({ orgName }: { orgName: string }) {
  const half = Math.ceil(FEATURE_PAGES.length / 2);
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="grid">
          <div className="brand">
            <img src="/brand/samptrek-logo-dark.svg" alt="SampTrek" width={176} height={44} loading="lazy" />
            <p>Market research project management and fieldwork software. Projects on track, from the won bid to the paid invoice.</p>
          </div>
          <nav aria-label="Features"><h2>Features</h2>{FEATURE_PAGES.slice(0, half).map((f) => <Link key={f.slug} href={`/features/${f.slug}`}>{f.name}</Link>)}</nav>
          <nav aria-label="More features"><h2>More</h2>{FEATURE_PAGES.slice(half).map((f) => <Link key={f.slug} href={`/features/${f.slug}`}>{f.name}</Link>)}<Link href="/features">All features</Link></nav>
          <nav aria-label="Company and help"><h2>SampTrek</h2><Link href="/home">Home</Link><Link href="/pricing">Pricing</Link><Link href="/security">Security</Link><Link href="/support">Help &amp; Support</Link><Link href="/support#contact">Contact us</Link><Link href="/status">System status</Link><Link href="/login">Sign in</Link><Link href="/register">Create account</Link></nav>
        </div>
        <div className="big" aria-hidden>SampTrek</div>
        <div className="low">
          <span>© {new Date().getFullYear()} {orgName}. SampTrek is a Sampledge product.</span>
          <span>A product of <img src="/brand/sampledge-logo-on-dark.svg" alt="Sampledge" width={110} height={22} loading="lazy" /></span>
        </div>
      </div>
    </footer>
  );
}
