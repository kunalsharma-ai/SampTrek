import Link from 'next/link';
import type { Metadata } from 'next';
import './(site)/site.css';

export const metadata: Metadata = { title: 'Page not found · SampTrek', robots: { index: false, follow: true } };

/** 404 for every address that does not exist: a real 404 status, no index, and links back to useful pages. */
export default function NotFound() {
  return (
    <div className="st">
      <main className="lost" style={{ marginTop: 0 }}>
        <div style={{ display: 'grid', gap: 22, justifyItems: 'center' }}>
          <span className="eyebrow" style={{ color: 'var(--sun)' }}>Error 404</span>
          <div className="big404 grad" aria-hidden>404</div>
          <h1 style={{ fontSize: 'clamp(1.6rem, 3.4vw, 2.6rem)' }}>This page is <em className="serif" style={{ color: 'var(--sun)' }}>off track</em>.</h1>
          <p className="lead" style={{ color: '#c9c3e6', textAlign: 'center' }}>The address may have changed or never existed. These will get you moving again:</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
            <Link href="/" className="btn sun">Open SampTrek</Link>
            <Link href="/home" className="btn line">Website home</Link>
            <Link href="/features" className="btn line">Features</Link>
            <Link href="/support" className="btn line">Help &amp; Support</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
