'use client';
import clsx from 'clsx';
import { ArrowUpRight, Eye, KeyRound, LogOut, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BrandIcon } from '@/components/brand-mark';
import { CONSOLE_ROLE, ConsoleContext, type ConsoleMe } from '@/components/console/context';
import { CONSOLE_NAV, consoleItemFor } from '@/components/console/nav';
import { LogoLoader } from '@/components/logo-loader';
import { Popover } from '@/components/shell/popover';
import { ThemeMenu } from '@/components/shell/theme-menu';
import { Empty, ErrorBox } from '@/components/ui';
import { ApiError, get, post } from '@/lib/api';

/** The Console Admin (docs/CONSOLE_ADMIN.md): its own sign-in, menu and look around the pages for running SampTrek. */
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<ConsoleMe | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [menu, setMenu] = useState(false);
  // Without a session, lib/api.ts opens the sign-in page.
  const reload = useCallback(() => { get<ConsoleMe>('/console/me').then(setMe).catch((e) => { if (!(e instanceof ApiError && e.status === 401)) setError(e); }); }, []);
  useEffect(reload, [reload]);
  useEffect(() => { setMenu(false); }, [pathname]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menu]);
  const state = useMemo(() => me && { me, reload, can: (need: string) => need === 'any' || (need === 'owner' ? me.owner : me.permissions.includes(need)) }, [me, reload]);

  if (error) return <div className="mx-auto max-w-lg p-8"><ErrorBox error={error} /></div>;
  if (!me || !state) return <div className="grid min-h-screen place-items-center"><LogoLoader label="Opening the Console Admin" /></div>;

  const item = consoleItemFor(pathname);
  const blocked = item && !state.can(item.view);
  const onlyLook = item?.manage && !blocked && !state.can(item.manage);
  const signOut = async () => { await post('/console/logout').catch(() => undefined); window.location.href = '/console/login'; };
  const nav = (
    <>
      <Link href="/console" className="flex items-center gap-2.5 px-2 py-1">
        <BrandIcon brand={{ appName: 'SampTrek', iconUrl: null }} className="h-9 w-9" />
        <span><span className="block text-base font-bold leading-tight text-white" translate="no">SampTrek</span><span className="con-pill mt-0.5 inline-block rounded-full px-2 text-[10px] font-bold uppercase tracking-wider">Console Admin</span></span>
      </Link>
      <nav aria-label="Console Admin" className="mt-5 flex-1 space-y-4 overflow-y-auto px-3 pb-6 -mx-3">
        {CONSOLE_NAV.map((g) => {
          const items = g.items.filter((i) => state.can(i.view));
          return items.length > 0 && (
            <div key={g.group}>
              {g.group !== 'Home' && <div className="con-group mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider">{g.group}</div>}
              {items.map((i) => (
                <Link key={i.href} href={i.href} aria-current={item === i ? 'page' : undefined} className="con-link flex items-center gap-3 rounded-xl px-3 py-2 text-sm">
                  <i.icon className="h-4 w-4 shrink-0" aria-hidden />{i.label}
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
    </>
  );

  return (
    <ConsoleContext.Provider value={state}>
      <a href="#console-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-panel focus:p-3">Skip to the page</a>
      <div className="flex min-h-screen">
        <aside className="con-side sticky top-0 hidden h-screen w-64 shrink-0 flex-col p-4 lg:flex">{nav}</aside>
        {menu && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" className="absolute inset-0 bg-black/50" aria-label="Close the menu" onClick={() => setMenu(false)} />
            <aside className="con-side relative flex h-full w-72 max-w-[85vw] flex-col p-4">
              <button type="button" className="absolute right-3 top-4 grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10" aria-label="Close the menu" onClick={() => setMenu(false)}><X className="h-5 w-5" /></button>
              {nav}
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="glass sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line px-4 sm:px-6">
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-sunken lg:hidden" aria-label="Open the menu" aria-expanded={menu} onClick={() => setMenu(true)}><Menu className="h-5 w-5" /></button>
            <span className="truncate text-sm font-semibold">{pathname.startsWith('/console/account') ? 'My account' : item?.label}</span>
            <div className="ml-auto flex items-center gap-1">
              {me.superAdmin && <Link href="/" className="btn-ghost hidden py-1.5 text-xs sm:inline-flex">Open SampTrek<ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link>}
              <ThemeMenu showStudio={false} />
              <Popover label="Your account" wide width="w-64" trigger={<span className="con-ic con-violet h-8 w-8 !rounded-full text-xs font-bold">{me.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>}>
                {(close) => (
                  <div className="p-2 text-sm">
                    <div className="border-b border-line px-2 pb-3 pt-1"><div className="font-semibold">{me.name}</div><div className="truncate text-xs text-muted" translate="no">{me.email}</div><span className="chip mt-2 bg-brand/10 text-brand">{me.superAdmin ? 'Super Admin · ' : ''}{CONSOLE_ROLE[me.role][0]}</span></div>
                    <Link href="/console/account" onClick={close} className="mt-1 flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-sunken"><KeyRound className="h-4 w-4" aria-hidden />My account</Link>
                    <button type="button" onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-sunken"><LogOut className="h-4 w-4" aria-hidden />Sign out of the console</button>
                  </div>
                )}
              </Popover>
            </div>
          </header>
          <main id="console-main" className={clsx('con-main mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6')}>
            {onlyLook && <p className="mb-4 flex items-center gap-2 rounded-xl bg-info/10 px-4 py-2.5 text-sm text-info"><Eye className="h-4 w-4 shrink-0" aria-hidden />You can look at this page. An Owner can give you permission to change it.</p>}
            {blocked ? <Empty>Your console access does not include this page. An Owner can change that.</Empty> : children}
          </main>
        </div>
      </div>
    </ConsoleContext.Provider>
  );
}
