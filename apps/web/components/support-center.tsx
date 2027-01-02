'use client';
import clsx from 'clsx';
import { Activity, Bell, BookOpen, ChevronDown, Compass, FolderKanban, KeyRound, LifeBuoy, Mail, MessageSquareHeart, Palette, Radar, Rocket, Search, Send, User, Wrench, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ContactForm, SupportTickets } from '@/components/support-forms';
import { FAQ_CATEGORIES, matchFaq, type FaqCategory } from '@/lib/faq';

const ICONS: Record<FaqCategory['icon'], typeof Rocket> = { rocket: Rocket, compass: Compass, folder: FolderKanban, palette: Palette, user: User, key: KeyRound, bell: Bell, chart: Activity, wrench: Wrench, radar: Radar };
const TONES = ['tone-violet', 'tone-blue', 'tone-amber', 'tone-pink', 'tone-cyan', 'tone-green', 'tone-red', 'tone-brand', 'tone-violet'];

/** One question: opens smoothly, numbered steps when it has them. */
function Question({ q, a, steps, open, onToggle }: { q: string; a: string; steps?: string[]; open: boolean; onToggle: () => void }) {
  return (
    <div className={clsx('rounded-xl border transition-colors duration-[var(--dur)]', open ? 'border-brand/40 bg-brand/[0.04]' : 'border-transparent hover:bg-sunken/60')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-3 py-3 text-left text-sm font-semibold">
        <span className="min-w-0 flex-1">{q}</span>
        <ChevronDown className={clsx('mt-0.5 h-4 w-4 shrink-0 text-muted transition-transform duration-[var(--dur-slow)]', open && 'rotate-180 text-brand')} aria-hidden />
      </button>
      <div className="nav-sub" data-open={open} inert={!open}>
        <div>
          <div className="px-3 pb-3 text-sm text-muted">
            <p>{a}</p>
            {steps && (
              <ol className="mt-2 space-y-1.5">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-2.5"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-neon text-[11px] font-bold">{i + 1}</span><span className="text-ink">{s}</span></li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Help & Support centre (docs/EXPERIENCE_REDESIGN.md): searchable FAQ by category, getting started,
 * troubleshooting, contact support and feedback. Used on the public /support page and on Help in the app.
 * Contact and feedback go to the organisation's support email (Settings → Branding → Support email);
 * without one, people are told to ask their admin. Once the Console Admin is set up, signed-in staff can also send the
 * SampTrek team a ticket, and the public page has a Contact us form (docs/CONSOLE_ADMIN.md).
 */
export function SupportCenter({ supportEmail, signedIn, appName = 'SampTrek', showTitle = true, contactForm = false }: { supportEmail?: string | null; signedIn: boolean; contactForm?: boolean; appName?: string; showTitle?: boolean }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [fb, setFb] = useState({ kind: 'Idea', text: '' });

  // /support#login and the like open that category.
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h && FAQ_CATEGORIES.some((c) => c.id === h)) setCat(h);
  }, []);

  const results = useMemo(
    () => FAQ_CATEGORIES.filter((c) => cat === 'all' || c.id === cat || q).map((c) => ({ ...c, items: c.items.filter((i) => matchFaq(i, q)) })).filter((c) => c.items.length),
    [q, cat],
  );
  const count = results.reduce((n, c) => n + c.items.length, 0);
  const mail = (subject: string, body = '') => `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div className="space-y-6" data-section="help">
      {/* Search hero */}
      <section className={clsx('sec-hero flex-col !items-stretch !gap-4 p-6 sm:p-8', !showTitle && 'sec-soft')}>
        {showTitle && <div className="flex items-center gap-3">
          <span className="sec-tile h-12 w-12 shrink-0" aria-hidden><LifeBuoy className="h-6 w-6" /></span>
          <div className="min-w-0">
            <div className="sec-kicker">Help &amp; Support</div>
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">How can we help?</h2>
          </div>
        </div>}
        <label className="relative block">
          <span className="sr-only">Search the help</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input h-12 rounded-full pl-12 pr-10 text-base" placeholder="Search: reset password, dark mode, invoices…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button type="button" onClick={() => setQ('')} className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-sunken" aria-label="Clear search"><X className="h-4 w-4" /></button>}
        </label>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="FAQ categories">
          {[{ id: 'all', title: 'All topics' }, ...FAQ_CATEGORIES].map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} onClick={() => { setCat(c.id); setOpen(null); }}
              className={clsx('rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-[var(--dur)]', cat === c.id ? 'border-transparent bg-neon' : 'border-line bg-panel/60 text-muted hover:text-ink')}>
              {c.title}
            </button>
          ))}
        </div>
      </section>

      {/* Category cards */}
      {!q && cat === 'all' && (
        <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {FAQ_CATEGORIES.map((c, i) => {
            const Icon = ICONS[c.icon];
            return (
              <button key={c.id} type="button" onClick={() => { setCat(c.id); document.getElementById('faq-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="card lift flex items-start gap-3 p-4 text-left">
                <span className={clsx('icon-tile', TONES[i % TONES.length])} aria-hidden><Icon className="h-5 w-5" /></span>
                <span className="min-w-0">
                  <span className="block font-semibold">{c.title}</span>
                  <span className="block text-sm text-muted">{c.blurb}</span>
                  <span className="mt-1 block text-xs font-medium text-brand">{c.items.length} answers</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {signedIn && <SupportTickets />}
      {contactForm && <ContactForm />}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div id="faq-list" className="min-w-0 scroll-mt-24 space-y-4">
          {q && <p className="text-sm text-muted" aria-live="polite">{count} answer{count === 1 ? '' : 's'} for “{q}”</p>}
          {results.length === 0 && (
            <div className="card p-8 text-center text-sm text-muted">Nothing matches “{q}”. Try other words{supportEmail ? ', or contact support' : ''}.</div>
          )}
          {results.map((c) => {
            const Icon = ICONS[c.icon];
            return (
              <section key={c.id} id={c.id} className="card scroll-mt-24 p-4 sm:p-5">
                <h3 className="mb-2 flex items-center gap-2 px-1 text-base font-bold"><Icon className="h-4 w-4 text-brand" aria-hidden />{c.title}</h3>
                <div className="space-y-1">
                  {c.items.map((it) => {
                    const key = `${c.id}:${it.q}`;
                    return <Question key={key} {...it} open={open === key || (!!q && c.items.length <= 2)} onToggle={() => setOpen(open === key ? null : key)} />;
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <section className="card overflow-hidden" data-section="projects">
            <div className="sec-hero sec-soft !min-h-0 !rounded-none !border-0 !border-b !p-4"><span className="sec-tile h-9 w-9 shrink-0" aria-hidden><BookOpen className="h-4 w-4" /></span><div className="min-w-0"><div className="sec-kicker">Getting started</div><div className="font-semibold">Your first ten minutes</div></div></div>
            <ol className="space-y-2.5 p-4 text-sm">
              {['Sign in and watch the welcome (or skip it).', 'Take the product tour from your name in the top bar.', 'Add a client, then a vendor.', 'Create a project and paste the client survey link with {uid}.', 'Test it with the test link, then go live.'].map((s, i) => (
                <li key={s} className="flex gap-2.5"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-neon text-[11px] font-bold">{i + 1}</span><span>{s}</span></li>
              ))}
            </ol>
            {signedIn && <div className="border-t border-line p-3"><a href="#guides" className="text-sm font-medium text-brand hover:underline">Step-by-step guides with screenshots ↓</a></div>}
          </section>

          <section id="contact" className="card scroll-mt-24 p-4" data-section="workspace">
            <div className="flex items-center gap-2"><span className="sec-tile h-9 w-9 shrink-0" aria-hidden><Mail className="h-4 w-4" /></span><div className="font-semibold">Contact support</div></div>
            {supportEmail ? (
              <>
                <p className="mt-2 text-sm text-muted">Write to the {appName} support team. Include what you clicked and what you saw; a screenshot helps.</p>
                <a href={mail(`${appName} support request`)} className="btn-primary mt-3 w-full"><Send className="h-4 w-4" /> Email <span className="truncate" translate="no">{supportEmail}</span></a>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">{signedIn ? 'Ask your organisation’s admin. Admins can show a support email here from Settings → Branding → Support email.' : 'Ask the admin of your company’s SampTrek workspace, or the person who invited you.'}</p>
            )}
            <Link href="/status" className="mt-3 flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><Activity className="h-4 w-4" aria-hidden />Service status</Link>
          </section>

          <section className="card p-4" data-section="appearance">
            <div className="flex items-center gap-2"><span className="sec-tile h-9 w-9 shrink-0" aria-hidden><MessageSquareHeart className="h-4 w-4" /></span><div className="font-semibold">Send feedback</div></div>
            {supportEmail ? (
              <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); window.location.href = mail(`${appName} feedback: ${fb.kind}`, fb.text); }}>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-sunken p-1" role="radiogroup" aria-label="Kind of feedback">
                  {['Idea', 'Problem', 'Praise'].map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={fb.kind === k} onClick={() => setFb({ ...fb, kind: k })} className={clsx('rounded-md py-1 text-xs', fb.kind === k ? 'bg-panel font-semibold shadow-sm' : 'text-muted')}>{k}</button>
                  ))}
                </div>
                <textarea className="input min-h-[90px]" maxLength={2000} placeholder="Tell us what would make SampTrek better…" value={fb.text} onChange={(e) => setFb({ ...fb, text: e.target.value })} required aria-label="Your feedback" />
                <button className="btn-ghost w-full" disabled={!fb.text.trim()}><Send className="h-4 w-4" /> Send feedback</button>
                <p className="text-[11px] text-muted">Opens your email app with the message ready to send.</p>
              </form>
            ) : (
              <p className="mt-2 text-sm text-muted">Share ideas and problems with your admin; they can pass them on to the SampTrek team.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
