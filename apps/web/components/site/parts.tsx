/* eslint-disable @next/next/no-img-element */
import { ArrowRight, Check, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { FEATURE_PAGES, SHOT, type FeaturePage, type ShotKey } from '@/lib/site-content';
import { Icon } from './icons';

/**
 * A real SampTrek screen in a browser frame. The picture keeps its 16:10 shape (width and height are set, so
 * nothing jumps while it loads) and nothing is drawn over it. `priority` is only for the first screen of a page.
 */
export function Shot({ k, alt, path, priority, live, caption, className }: { k: ShotKey; alt: string; path?: string; priority?: boolean; live?: boolean; caption?: string; className?: string }) {
  const s = SHOT[k];
  return (
    <figure className={className}>
      <div className="frame">
        <div className="top" aria-hidden>
          <span className="dots"><i /><i /><i /></span>
          <span className="url"><LockKeyhole />samptrek.sampledge.com{path ?? ''}</span>
          {live && <span className="live">LIVE</span>}
        </div>
        <div className="pic">
          <img src={s.src} alt={alt} width={1920} height={1200} loading={priority ? 'eager' : 'lazy'} decoding={priority ? 'sync' : 'async'} fetchPriority={priority ? 'high' : 'auto'} sizes="(max-width: 960px) 100vw, 1240px" />
        </div>
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

export function Head({ eyebrow, title, text, center, as: H = 'h2', id }: { eyebrow: string; title: React.ReactNode; text?: string; center?: boolean; as?: 'h1' | 'h2'; id?: string }) {
  return (
    <div className={center ? 'head center' : 'head'} data-rise>
      <span className="eyebrow">{eyebrow}</span>
      <H id={id}>{title}</H>
      {text && <p className="lead">{text}</p>}
    </div>
  );
}

export function JsonLd({ data }: { data: object }) {
  // JSON.stringify never produces "</script"; "<" is escaped anyway so the block can never close early.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export function Crumbs({ trail }: { trail: { name: string; path: string }[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="crumbs">
        {trail.map((t, i) => (
          <li key={t.path}>{i < trail.length - 1 ? <Link href={t.path}>{t.name}</Link> : <span aria-current="page">{t.name}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div>
      {items.map((f, i) => (
        <details key={f.q} data-rise style={{ '--d': i % 4 } as React.CSSProperties} open={i === 0}>
          <summary><span>{f.q}</span><span className="pm" aria-hidden /></summary>
          <p className="ans">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function Ticks({ items }: { items: string[] }) {
  return <ul>{items.map((x) => <li key={x}><Check aria-hidden />{x}</li>)}</ul>;
}

export function CtaBand({ signup, title, text }: { signup: boolean; title?: React.ReactNode; text?: string }) {
  return (
    <section className="ch cta" aria-labelledby="cta-title">
      <div className="wrap inner">
        <span className="eyebrow" data-rise>Projects on track</span>
        <h2 id="cta-title" data-rise>{title ?? <>Put your next project <em className="serif">on track</em>.</>}</h2>
        <p className="lead" data-rise style={{ color: '#d6d0f2' }}>{text ?? 'Create your company account in three short steps, or sign in if your team already uses SampTrek.'}</p>
        <div className="ctas" data-rise>
          {signup ? <Link href="/register" className="btn sun big">Get Started <ArrowRight aria-hidden /></Link> : <Link href="/support#contact" className="btn sun big">Ask for access <ArrowRight aria-hidden /></Link>}
          <Link href="/login" className="btn line big">Sign in</Link>
        </div>
      </div>
    </section>
  );
}

export function FeatureCards({ items, level = 'h3' }: { items: FeaturePage[]; level?: 'h2' | 'h3' }) {
  const H = level;
  return (
    <ul className="fgrid">
      {items.map((f, i) => (
        <li key={f.slug} data-tone={f.tone} data-rise style={{ '--d': i % 3 } as React.CSSProperties}>
          <span className="i"><Icon name={f.icon} /></span>
          <H style={{ fontFamily: 'var(--f-display)', fontSize: '1.2rem', lineHeight: 1.2, fontWeight: 700 }}>{f.name}</H>
          <p>{f.description}</p>
          <span className="txtlink">Explore {f.name.toLowerCase()} <ArrowRight aria-hidden /></span>
          <Link href={`/features/${f.slug}`} className="cover" aria-label={f.name} />
        </li>
      ))}
    </ul>
  );
}

export const relatedOf = (f: FeaturePage) => f.related.map((s) => FEATURE_PAGES.find((x) => x.slug === s)).filter((x): x is FeaturePage => !!x);

/** The dark top of every inner page: breadcrumb, H1 (the page's primary keyword), intro, buttons and a real screen. */
export function PageHero({ trail, eyebrow, title, intro, shot, alt, path, glow, children }: { trail: { name: string; path: string }[]; eyebrow: string; title: React.ReactNode; intro: string; shot?: ShotKey; alt?: string; path?: string; glow?: string; children?: React.ReactNode }) {
  return (
    <section className="phero" aria-labelledby="page-title" style={glow ? ({ '--glow': glow } as React.CSSProperties) : undefined}>
      <div className="sky" aria-hidden><i /><i /></div>
      <div className="wrap">
        <Crumbs trail={trail} />
        <div className={shot ? 'in2' : ''}>
          <div>
            <span className="eyebrow" style={{ color: 'var(--sun)' }} data-rise>{eyebrow}</span>
            <h1 id="page-title" style={{ marginTop: 18, maxWidth: shot ? undefined : '18ch' }} data-rise>{title}</h1>
            <p className="lead" data-rise style={{ '--d': 1 } as React.CSSProperties}>{intro}</p>
            <div className="ctas" data-rise style={{ '--d': 2 } as React.CSSProperties}>
              {children ?? <><Link href="/register" className="btn sun">Get Started <ArrowRight aria-hidden /></Link><Link href="/login" className="btn line">Sign in</Link></>}
            </div>
          </div>
          {shot && <div data-rise="scale"><Shot k={shot} alt={alt ?? SHOT[shot].alt} path={path} priority /></div>}
        </div>
      </div>
    </section>
  );
}
