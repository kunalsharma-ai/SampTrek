'use client';
/* eslint-disable @next/next/no-img-element */
import { ArrowRight, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { usePublicBrand } from '@/lib/branding';
import { SITE_NAV } from '@/lib/site-content';

/**
 * Website header: see-through over the dark hero, solid once the page scrolls, hidden while scrolling down and
 * back when scrolling up. Phones get a full-screen menu. A white-labelled address never shows the website
 * (it belongs to one organisation), so it goes straight to its sign-in page.
 */
export function SiteHeader({ signup }: { signup: boolean }) {
  const brand = usePublicBrand();
  const path = usePathname();
  const [solid, setSolid] = useState(false);
  const [hide, setHide] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => { if (brand && !brand.default && brand.custom) window.location.replace('/login'); }, [brand]);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    let last = window.scrollY;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        setSolid(y > 24);
        setHide(y > 420 && y > last + 4);
        if (y < last - 4 || y < 420) setHide(false);
        last = y;
      });
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); cancelAnimationFrame(raf); };
  }, []);
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [open]);

  const current = (href: string) => (href === path ? 'page' : href.startsWith('/features') && path.startsWith('/features') ? 'page' : undefined);
  return (
    <>
      <header className="hdr" data-solid={solid || open} data-hide={hide && !open}>
        <div className="bar">
          <Link href="/home" className="logo" aria-label="SampTrek home"><img src="/brand/samptrek-logo-dark.svg" alt="SampTrek" width={160} height={40} /></Link>
          <nav className="links" aria-label="Website">
            {SITE_NAV.map((n) => <Link key={n.href} href={n.href} aria-current={current(n.href)}>{n.label}</Link>)}
          </nav>
          <div className="acts">
            <Link href="/login" className="btn line sm hide-m">Sign in</Link>
            {signup ? <Link href="/register" className="btn sun sm">Create account <ArrowRight aria-hidden /></Link> : <Link href="/support#contact" className="btn sun sm">Ask for access</Link>}
          </div>
          <button type="button" className="burger" aria-expanded={open} aria-controls="site-drawer" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </div>
      </header>
      <nav id="site-drawer" className="drawer" data-open={open} aria-label="Website menu" aria-hidden={!open} inert={!open}>
        {SITE_NAV.map((n) => <Link key={n.href} href={n.href} onClick={() => setOpen(false)}>{n.label}</Link>)}
        <Link href="/support">Help &amp; Support</Link>
        <Link href="/login" className="btn line big">Sign in</Link>
        {signup && <Link href="/register" className="btn sun big">Create account <ArrowRight aria-hidden /></Link>}
      </nav>
    </>
  );
}
