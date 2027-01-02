import Script from 'next/script';
import { preload } from 'react-dom';
import { SiteFooter } from '@/components/site/footer';
import { SiteHeader } from '@/components/site/header';
import { SiteMotion } from '@/components/site/motion';
import { websiteSeo } from '@/lib/site-seo';
import './site.css';

const API = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

/** Whether "Create account" is offered (Super Admin → Registrations). Cached for a minute; closed if the API is away. */
async function registrationOpen() {
  try {
    const r = await fetch(`${API}/api/v1/public/register`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(2500) });
    return r.ok ? !!((await r.json()) as { open?: boolean }).open : false;
  } catch { return false; }
}

/**
 * The public website (docs/WEBSITE.md): /home, /features, /features/<slug>, /security. Pages are rendered on the
 * server, so search engines read the full text without running JavaScript; small client parts add the motion.
 * Google Analytics 4 / Tag Manager load only here, and only when their ids are saved in Super Admin → Website & SEO.
 */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  preload('/fonts/unbounded-latin-700-normal.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  preload('/fonts/schibsted-grotesk-latin-400-normal.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  preload('/fonts/instrument-serif-latin-400-italic.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  const [seo, signup] = await Promise.all([websiteSeo(), registrationOpen()]);
  return (
    <div className="st">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('st-js')" }} />
      <a href="#main" className="skip">Skip to content</a>
      <SiteHeader signup={signup} />
      <main id="main">{children}</main>
      <SiteFooter orgName={seo.organization?.name || 'Sampledge'} />
      <SiteMotion />
      {seo.gtmId && (
        <>
          <Script id="gtm" strategy="afterInteractive">{`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${JSON.stringify(seo.gtmId)});`}</Script>
          <noscript><iframe title="Google Tag Manager" src={`https://www.googletagmanager.com/ns.html?id=${encodeURIComponent(seo.gtmId)}`} height="0" width="0" style={{ display: 'none', visibility: 'hidden' }} /></noscript>
        </>
      )}
      {seo.ga4Id && !seo.gtmId && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(seo.ga4Id)}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(seo.ga4Id)});`}</Script>
        </>
      )}
    </div>
  );
}
