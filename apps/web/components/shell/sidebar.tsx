'use client';
import clsx from 'clsx';
import { ChevronDown, ChevronsDownUp, ChevronsLeft, ChevronsRight, ChevronsUpDown, Search, Star, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useMe } from '@/components/me';
import { BrandIcon, ProductLogo } from '@/components/brand-mark';
import { DEFAULT_BRAND } from '@/lib/branding';
import { useTheme } from '@/components/theme';
import { sectionOf } from '@/lib/sections';
import { activeItem, NAV_GROUP_ICON, NAV_GROUP_LABEL, NAV_GROUPS, NAV_SECTIONS, recordRecent, searchNav, visibleNav, type NavGroup, type NavItem } from './nav';

/*
 * Main navigation (docs/NAVIGATION.md). Everything here comes from the one config in ./nav.ts.
 *
 * Causes of the old "click does nothing / opens the wrong page" problems, and what replaced them:
 * 1. An invisible favourite star lay over the right part of every link, so clicks there starred the
 *    page instead of opening it. The star now has its own column outside the link and is only
 *    clickable while shown.
 * 2. Item, Group and Heading were components created inside the render, so every re-render (badges
 *    refresh, saved preferences, page change) threw the whole menu away and rebuilt it under the cursor.
 *    They are now module-level components.
 * 3. Going to another page closed the group you came from and opened the new one, so rows moved under
 *    the pointer and the next click hit a different page. Groups now only open or close when you say so
 *    (the group of the page you open is opened, nothing is closed).
 * 4. In icon-only mode the open group's pages were still drawn, squeezed to 10 px wide, and swallowed
 *    clicks. Icon-only mode now draws only icons, with a tooltip and a fly-out for each group.
 */

const OPEN_KEY = 'samptrek:nav-open';
function readOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function saveOpen(v: string[]) {
  try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); } catch { /* private window */ }
}

function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1024px)');
    const on = () => setWide(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

type Tip = (label: string | null, el?: HTMLElement) => void;

const Badge = ({ n, dot }: { n: number; dot?: boolean }) =>
  n > 0 ? (
    <span className={clsx('nav-badge', dot && 'nav-badge-dot')} aria-label={`${n} new`}>{n > 99 ? '99+' : n}</span>
  ) : null;

interface RowProps { n: NavItem; active: boolean; starred: boolean; badge: number; iconOnly: boolean; fav?: boolean; hint?: string; onFav: (href: string) => void; onTip: Tip }
/** One page in the menu: the link, and the star in its own column beside it (never on top of it). */
const NavRow = memo(function NavRow({ n, active, starred, badge, iconOnly, fav, hint, onFav, onTip }: RowProps) {
  return (
    <div className="nav-row" data-grp={n.group} data-section={sectionOf(n.href)} data-anim={NAV_SECTIONS[n.group].motion}>
      <Link
        href={n.href}
        data-tour={fav || hint ? undefined : `nav:${n.href}`}
        aria-current={active ? 'page' : undefined}
        aria-label={iconOnly ? n.label : undefined}
        onMouseEnter={iconOnly ? (e) => onTip(n.label, e.currentTarget) : undefined}
        onMouseLeave={iconOnly ? () => onTip(null) : undefined}
        onFocus={iconOnly ? (e) => onTip(n.label, e.currentTarget) : undefined}
        onBlur={iconOnly ? () => onTip(null) : undefined}
        className={clsx('nav-item', iconOnly && 'nav-item-icon', !active && 'text-sidebar-muted hover:text-sidebar-ink')}
      >
        <span className="nav-beam" aria-hidden />
        <span className="nav-ico"><n.icon className="h-4 w-4" aria-hidden /></span>
        {!iconOnly && (
          <span className="min-w-0 flex-1">
            <span className="block truncate">{n.label}</span>
            {hint && <span className="block truncate text-[11px] font-normal opacity-70">{hint}</span>}
          </span>
        )}
        <Badge n={badge} dot={iconOnly} />
      </Link>
      {!iconOnly && (
        <button
          type="button"
          className="nav-star"
          onClick={() => onFav(n.href)}
          aria-label={starred ? `Remove ${n.label} from favorites` : `Add ${n.label} to favorites`}
          aria-pressed={starred}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
        >
          <Star className={clsx('h-3.5 w-3.5', starred && 'fill-current')} aria-hidden />
        </button>
      )}
    </div>
  );
});

interface GroupProps {
  g: NavGroup; list: NavItem[]; expanded: boolean; activeHref?: string; favorites: string[]; badges: Record<string, number>;
  iconOnly: boolean; flyoutOpen: boolean; onToggle: (g: NavGroup, el: HTMLElement) => void; onFav: (href: string) => void; onTip: Tip;
}
/** A main menu: a button (with a chevron, so it reads as "opens") whose pages slide open below it. */
const NavGroupPanel = memo(function NavGroupPanel({ g, list, expanded, activeHref, favorites, badges, iconOnly, flyoutOpen, onToggle, onFav, onTip }: GroupProps) {
  const Icon = NAV_GROUP_ICON[g];
  const label = NAV_GROUP_LABEL[g] ?? g;
  const holdsActive = list.some((n) => n.href === activeHref);
  const count = list.reduce((a, n) => a + (badges[n.href] ?? 0), 0);
  const sec = NAV_SECTIONS[g];
  return (
    <div className={clsx('nav-panel', iconOnly && 'nav-panel-icon')} data-grp={g} data-section={sec.colour} data-anim={sec.motion} data-open={!iconOnly && expanded} data-holds={holdsActive || undefined}>
      <button
        type="button"
        aria-expanded={iconOnly ? flyoutOpen : expanded}
        aria-haspopup={iconOnly ? 'menu' : undefined}
        aria-label={iconOnly ? label : undefined}
        onClick={(e) => onToggle(g, e.currentTarget)}
        onMouseEnter={iconOnly ? (e) => onTip(label, e.currentTarget) : undefined}
        onMouseLeave={iconOnly ? () => onTip(null) : undefined}
        onFocus={iconOnly ? (e) => onTip(label, e.currentTarget) : undefined}
        onBlur={iconOnly ? () => onTip(null) : undefined}
        className={clsx('nav-group', iconOnly && 'nav-item-icon', holdsActive ? 'text-sidebar-ink' : 'text-sidebar-muted hover:text-sidebar-ink')}
      >
        <span className="nav-orb">{iconOnly && <Icon className="h-4 w-4" aria-hidden />}</span>
        {!iconOnly && <span className="nav-gtitle flex-1 truncate">{label}</span>}
        {(!expanded || iconOnly) && <Badge n={count} dot={iconOnly} />}
        {!iconOnly && <span className="nav-count" aria-label={`${list.length} pages`}>{String(list.length).padStart(2, '0')}</span>}
        {!iconOnly && <ChevronDown className="nav-chev h-3.5 w-3.5 shrink-0" aria-hidden />}
      </button>
      {!iconOnly && (
        // Always rendered so it opens and closes smoothly; closed rows are inert (not clickable or focusable).
        <div className="nav-sub" data-open={expanded} inert={!expanded}>
          <div>
            <div className="nav-sub-list">
              {list.map((n, i) => (
                <div key={n.href} style={{ '--i': i } as React.CSSProperties}>
                  <NavRow n={n} active={n.href === activeHref} starred={favorites.includes(n.href)} badge={badges[n.href] ?? 0} iconOnly={false} onFav={onFav} onTip={onTip} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

/** Main navigation: sections with their own colour and motion, favourites, menu search, expand/collapse all, icon-only mode. */
export function Sidebar({ mobileOpen, onClose, badges = {} }: { mobileOpen: boolean; onClose: () => void; badges?: Record<string, number> }) {
  const { prefs, update } = useTheme();
  const me = useMe();
  const router = useRouter();
  const brand = me?.branding ?? DEFAULT_BRAND;
  const pathname = usePathname();
  const wide = useWide();
  const iconOnly = prefs.sidebarCollapsed && wide;
  const role = me?.user.role;
  const features = me?.features;
  const items = useMemo(() => visibleNav(role, features), [role, features]);
  const active = activeItem(pathname, items);
  const activeHref = active?.href;
  const activeGroup = active?.group;
  const favorites = useMemo(() => prefs.favorites.map((h) => items.find((n) => n.href === h)).filter((n): n is NavItem => !!n), [prefs.favorites, items]);
  const groups = useMemo(() => NAV_GROUPS.map((g) => ({ g, list: items.filter((n) => n.group === g) })).filter((x) => x.list.length), [items]);

  // Favourites: the latest list is read through a ref so the callback (and every row) stays the same.
  const favRef = useRef(prefs.favorites);
  favRef.current = prefs.favorites;
  const onFav = useCallback((href: string) => {
    const f = favRef.current;
    update({ favorites: f.includes(href) ? f.filter((x) => x !== href) : [...f, href].slice(0, 20) });
  }, [update]);

  // Open groups: yours, remembered in this browser. Opening a page opens its group; nothing closes by itself.
  const [open, setOpen] = useState<string[]>(() => {
    const o = readOpen();
    return activeGroup && !o.includes(activeGroup) ? [...o, activeGroup] : o;
  });
  useEffect(() => {
    if (activeGroup) setOpen((o) => (o.includes(activeGroup) ? o : (saveOpen([...o, activeGroup]), [...o, activeGroup])));
  }, [activeGroup]);
  const setOpenSaved = useCallback((fn: (o: string[]) => string[]) => setOpen((o) => { const n = fn(o); saveOpen(n); return n; }), []);
  // The product tour can point at a page inside a closed group.
  useEffect(() => {
    const reveal = (e: Event) => {
      const g = items.find((n) => n.href === (e as CustomEvent<string>).detail)?.group;
      if (g) setOpenSaved((o) => (o.includes(g) ? o : [...o, g]));
    };
    window.addEventListener('samptrek:nav-reveal', reveal);
    return () => window.removeEventListener('samptrek:nav-reveal', reveal);
  }, [items, setOpenSaved]);

  // Recently visited pages (sections only, never project or client names) for Ctrl K search.
  const uid = me?.user.id;
  useEffect(() => { if (uid && activeHref) recordRecent(uid, activeHref); }, [uid, activeHref]);

  // Icon-only mode: a tooltip for each icon, and a fly-out with the group's pages.
  const [tip, setTipState] = useState<{ label: string; top: number; left: number } | null>(null);
  const onTip = useCallback<Tip>((label, el) => {
    if (!label || !el) return setTipState(null);
    const r = el.getBoundingClientRect();
    setTipState({ label, top: r.top + r.height / 2, left: r.right + 10 });
  }, []);
  const [flyout, setFlyout] = useState<{ g: NavGroup; top: number; left: number } | null>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const onToggle = useCallback((g: NavGroup, el: HTMLElement) => {
    if (iconOnly) {
      const r = el.getBoundingClientRect();
      const rows = items.filter((n) => n.group === g).length;
      setTipState(null);
      setFlyout((f) => (f?.g === g ? null : { g, top: Math.max(8, Math.min(r.top, window.innerHeight - 40 * rows - 64)), left: r.right + 8 }));
    } else setOpenSaved((o) => (o.includes(g) ? o.filter((x) => x !== g) : [...o, g]));
  }, [iconOnly, items, setOpenSaved]);
  useEffect(() => {
    if (!flyout) return;
    const close = (e: MouseEvent) => !flyRef.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.nav-panel-icon') && setFlyout(null);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setFlyout(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [flyout]);
  useEffect(() => { setFlyout(null); setTipState(null); }, [pathname, iconOnly]);

  // Phone drawer: Escape closes it.
  useEffect(() => {
    if (!mobileOpen) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [mobileOpen, onClose]);

  // Keep the open page in view inside the menu (direct links, back/forward, refresh).
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = setTimeout(() => navRef.current?.querySelector<HTMLElement>('.nav-item[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }), 320);
    return () => clearTimeout(t);
  }, [activeHref]);

  // Menu search.
  const [query, setQuery] = useState('');
  const found = useMemo(() => searchNav(query, items), [query, items]);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => setQuery(''), [pathname]);

  const allOpen = groups.every((x) => x.g === 'Main' || open.includes(x.g));
  const expandAll = () => setOpenSaved(() => groups.map((x) => x.g));
  const collapseAll = () => setOpenSaved(() => []);

  return (
    <aside
      aria-label="Main navigation"
      data-icon-only={iconOnly || undefined}
      className={clsx(
        'cst nav-shell fixed inset-y-0 left-0 z-40 flex w-[288px] max-w-[86vw] flex-col border-r border-sidebar-ink/10 bg-sidebar text-sidebar-ink transition-[transform,width] duration-[var(--dur-slow)] ease-[var(--ease)] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
        iconOnly ? 'lg:w-[76px]' : 'lg:w-[288px]',
        mobileOpen ? 'translate-x-0' : '-translate-x-full',
      )}
    >
      <div className="cst-sky" aria-hidden><i /><i /><i /></div>
      <div className={clsx('relative flex h-16 shrink-0 items-center justify-between px-4', iconOnly && 'justify-center px-0')}>
        <Link href="/" className="flex min-w-0 items-center gap-2.5 font-semibold tracking-tight" aria-label={iconOnly ? 'Dashboard' : undefined}>
          {brand.custom ? (
            <>
              <BrandIcon brand={brand} />
              {!iconOnly && (
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-[15px] font-bold tracking-wide">{brand.appName}</span>
                  <span className="block truncate text-[11px] font-normal text-sidebar-muted">{brand.tagline ?? 'Research project management'}</span>
                </span>
              )}
            </>
          ) : iconOnly ? <BrandIcon brand={brand} /> : <ProductLogo surface="sidebar" className="h-12" />}
        </Link>
        <button className="grid h-9 w-9 place-items-center rounded-lg hover:bg-sidebar-ink/10 lg:hidden" onClick={onClose} aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>

      {!iconOnly && (
        <div className="nav-tools">
          <label className="nav-search">
            <Search className="h-4 w-4 shrink-0" aria-hidden />
            <span className="sr-only">Find a page in the menu</span>
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur(); }
                if (e.key === 'Enter' && found[0]) { router.push(found[0].href); setQuery(''); onClose(); }
                if (e.key === 'ArrowDown') { e.preventDefault(); navRef.current?.querySelector<HTMLElement>('.nav-item')?.focus(); }
              }}
              placeholder="Find a page"
              type="search"
              autoComplete="off"
              spellCheck={false}
            />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear menu search" className="grid h-5 w-5 place-items-center rounded hover:bg-sidebar-ink/10"><X className="h-3.5 w-3.5" /></button>}
          </label>
          <button type="button" className="nav-tool" onClick={allOpen ? collapseAll : expandAll} aria-label={allOpen ? 'Collapse all menus' : 'Expand all menus'} title={allOpen ? 'Collapse all' : 'Expand all'}>
            {allOpen ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
          </button>
        </div>
      )}

      <nav ref={navRef} className={clsx('nav-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-3', iconOnly ? 'px-2.5' : 'px-3')}>
        {query.trim() ? (
          <div className="pt-1" role="region" aria-label="Menu search results" aria-live="polite">
            <div className="nav-heading">{found.length ? `${found.length} ${found.length === 1 ? 'page' : 'pages'} found` : 'No page found'}</div>
            {found.map((n) => (
              <NavRow key={`s-${n.href}`} n={n} active={n.href === activeHref} starred={prefs.favorites.includes(n.href)} badge={badges[n.href] ?? 0} iconOnly={false} hint={NAV_GROUP_LABEL[n.group] ?? 'Main'} onFav={onFav} onTip={onTip} />
            ))}
            {!found.length && <p className="px-3 text-xs text-sidebar-muted">Try another word, or press Ctrl K to search projects, clients and vendors.</p>}
          </div>
        ) : (
          <>
            {iconOnly ? (
              favorites.length > 0 && (
                <div className="nav-fav-icons">
                  {favorites.map((n) => <NavRow key={`f-${n.href}`} n={n} fav active={n.href === activeHref} starred badge={badges[n.href] ?? 0} iconOnly onFav={onFav} onTip={onTip} />)}
                </div>
              )
            ) : (
              <div className="nav-pins">
                <span className="nav-pins-t"><Star className="h-3 w-3" aria-hidden />Pinned</span>
                {favorites.length > 0 ? favorites.map((n) => (
                  <Link key={`f-${n.href}`} href={n.href} className="nav-pin" data-grp={n.group} aria-label={n.label} title={n.label} aria-current={n.href === activeHref ? 'page' : undefined}>
                    <n.icon className="h-4 w-4" aria-hidden />
                  </Link>
                )) : <span className="nav-pins-hint">Star a page to pin it here</span>}
              </div>
            )}
            <div className="nav-constellation">
              <span className="nav-spine" aria-hidden />
              {groups.map(({ g, list }) =>
                g === 'Main' ? (
                  <div key={g} className="nav-main" data-grp={g} data-section={NAV_SECTIONS.Main.colour}>
                    {!iconOnly && (
                      <div className="nav-group nav-group-static" data-holds={list.some((n) => n.href === activeHref) || undefined}>
                        <span className="nav-orb" />
                        <span className="nav-gtitle flex-1 truncate">Home</span>
                        <span className="nav-count">{String(list.length).padStart(2, '0')}</span>
                      </div>
                    )}
                    {list.map((n) => <NavRow key={n.href} n={n} active={n.href === activeHref} starred={prefs.favorites.includes(n.href)} badge={badges[n.href] ?? 0} iconOnly={iconOnly} onFav={onFav} onTip={onTip} />)}
                  </div>
                ) : (
                  <NavGroupPanel key={g} g={g} list={list} expanded={open.includes(g)} activeHref={activeHref} favorites={prefs.favorites} badges={badges} iconOnly={iconOnly} flyoutOpen={flyout?.g === g} onToggle={onToggle} onFav={onFav} onTip={onTip} />
                ),
              )}
            </div>
          </>
        )}
      </nav>

      {flyout && (
        <div ref={flyRef} role="menu" aria-label={NAV_GROUP_LABEL[flyout.g] ?? ''} className="nav-flyout cst-fly anim-pop" data-grp={flyout.g} data-section={NAV_SECTIONS[flyout.g].colour} style={{ top: flyout.top, left: flyout.left }}>
          <div className="nav-heading pt-1"><span className="nav-dot" aria-hidden />{NAV_GROUP_LABEL[flyout.g]}</div>
          {items.filter((n) => n.group === flyout.g).map((n) => (
            <div key={n.href} role="none">
              <NavRow n={n} active={n.href === activeHref} starred={prefs.favorites.includes(n.href)} badge={badges[n.href] ?? 0} iconOnly={false} fav onFav={onFav} onTip={onTip} />
            </div>
          ))}
        </div>
      )}
      {tip && iconOnly && <div className="nav-tip" role="tooltip" style={{ top: tip.top, left: tip.left }}>{tip.label}</div>}

      <div className="hidden shrink-0 border-t border-sidebar-ink/10 p-3 lg:block">
        <button
          type="button"
          onClick={() => update({ sidebarCollapsed: !prefs.sidebarCollapsed })}
          className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-muted hover:bg-sidebar-ink/5 hover:text-sidebar-ink', iconOnly && 'justify-center px-0')}
          aria-label={iconOnly ? 'Expand sidebar' : 'Collapse sidebar'}
          title="Icons only or full menu ( [ )"
        >
          {iconOnly ? <ChevronsRight className="h-[18px] w-[18px]" /> : <><ChevronsLeft className="h-[18px] w-[18px]" /> Icons only</>}
        </button>
      </div>
    </aside>
  );
}
