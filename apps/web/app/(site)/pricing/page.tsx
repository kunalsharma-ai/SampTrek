import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { CtaBand, JsonLd, PageHero } from '@/components/site/parts';
import { Plans } from '@/components/site/plans';
import { readPlans } from '@/lib/plans';
import { SITE_PAGES } from '@/lib/site-pages';
import { breadcrumbLd, graph, pageMetadata, softwareLd, webPageLd, websiteSeo } from '@/lib/site-seo';

const { title: TITLE, description: DESC } = SITE_PAGES['pricing'];
const TRAIL = [{ name: 'Home', path: '/home' }, { name: 'Pricing', path: '/pricing' }];

/** Made for each visitor, so a price changed in the Master Console shows within a minute (lib/plans.ts keeps it for 30 seconds). */
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return pageMetadata('pricing', { title: TITLE, description: DESC, path: '/pricing', keywords: SITE_PAGES['pricing'].keywords });
}

const API = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
async function signUp(): Promise<{ open: boolean; trialDays?: number }> {
  try {
    const r = await fetch(`${API}/api/v1/public/register`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(2500) });
    return r.ok ? await r.json() : { open: false };
  } catch { return { open: false }; }
}

export default async function PricingPage() {
  const [seo, data, form] = await Promise.all([websiteSeo(), readPlans(), signUp()]);
  const offers = (data?.plans ?? []).filter((p) => !p.priceText).flatMap((p) => p.prices.map((x) => ({
    '@type': 'Offer', name: p.name, ...(p.text ? { description: p.text } : {}), category: 'subscription', price: x.amount, priceCurrency: x.currency,
    priceSpecification: { '@type': 'UnitPriceSpecification', price: x.amount, priceCurrency: x.currency, valueAddedTaxIncluded: false, referenceQuantity: { '@type': 'QuantitativeValue', value: x.every === 'quarter' ? 3 : 1, unitCode: x.every === 'year' ? 'ANN' : 'MON' } },
  })));
  return (
    <>
      <JsonLd data={graph(seo, [{ ld: webPageLd(seo, '/pricing', TITLE, DESC) }, { kind: 'breadcrumbs', ld: breadcrumbLd(seo, TRAIL) }, ...(offers.length ? [{ kind: 'software' as const, ld: { ...softwareLd(seo), offers } }] : [])])} />
      <PageHero trail={TRAIL} eyebrow="Plans & pricing" title={<>Pick a plan. <em className="serif" style={{ color: 'var(--sun)' }}>Change it later.</em></>}
        intro={`Every plan is SampTrek on the web for your whole company. They differ in features and in how much you can run.${form.open && form.trialDays ? ` New accounts start with a ${form.trialDays}-day free trial.` : ''}`}>
        {form.open ? <Link href="/register" className="btn sun">Create account <ArrowRight aria-hidden /></Link> : <Link href="/support#contact" className="btn sun">Ask for access <ArrowRight aria-hidden /></Link>}
        <Link href="/support#contact" className="btn line">Ask a question</Link>
      </PageHero>
      <section className="ch paper" aria-label="Plans">
        <div className="wrap">
          {data?.plans.length ? <Plans data={data} signup={form.open} /> : (
            <div className="plans-none">
              <h2>{data ? 'Ask us for a plan' : 'The plans cannot be shown right now'}</h2>
              <p>{data ? 'No plan is listed here at the moment. Tell us about your team, and we will find what fits.' : 'Please try again in a few minutes, or ask us for the current prices.'}</p>
              <Link href="/support#contact" className="btn ink">Contact us <ArrowRight aria-hidden /></Link>
            </div>
          )}
        </div>
      </section>
      <CtaBand signup={form.open} />
    </>
  );
}
