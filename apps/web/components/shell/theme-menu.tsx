'use client';
import clsx from 'clsx';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import Link from 'next/link';
import { useTheme } from '@/components/theme';
import { THEMES, type Mode, type Theme } from '@/lib/theme';
import { Popover } from './popover';

export const MODES: { id: Mode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

/** The look of a theme as a three-colour swatch (used in menus and the sign-in pages). */
export function themeSwatch(t: Theme, dark: boolean) {
  const p = dark ? t.dark : t.light;
  return `radial-gradient(circle at 80% 20%, ${p.accent3}, transparent 55%), linear-gradient(135deg, ${p.brand} 0%, ${p.accent2} 70%), ${p.sidebar}`;
}

/** Light / dark / system and the theme gallery as round swatches. Shared by the top bar and the sign-in pages. */
export function QuickThemePicker({ compact = false }: { compact?: boolean }) {
  const { prefs, update } = useTheme();
  const dark = prefs.mode === 'dark' || (prefs.mode === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <div>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-sunken p-1" role="radiogroup" aria-label="Colour mode">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={prefs.mode === m.id} onClick={() => update({ mode: m.id })}
            className={clsx('flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs transition-colors duration-[var(--dur)]', prefs.mode === m.id ? 'bg-panel font-semibold text-ink shadow-sm' : 'text-muted hover:text-ink')}>
            <m.icon className="h-3.5 w-3.5" aria-hidden /> {m.label}
          </button>
        ))}
      </div>
      <div className={clsx('mt-3 grid gap-2', compact ? 'grid-cols-5' : 'grid-cols-5')} role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => {
          const on = prefs.theme === t.id;
          return (
            <button key={t.id} type="button" role="radio" aria-checked={on} title={`${t.name}: ${t.mood}`} aria-label={t.name} onClick={() => update({ theme: t.id, accent: null, accent2: null })}
              className={clsx('relative aspect-square rounded-full border-2 transition-transform duration-[var(--dur)] [transition-timing-function:var(--ease-spring)] hover:scale-110', on ? 'border-ink shadow-lg' : 'border-transparent')}
              style={{ background: themeSwatch(t, dark) }}>
              {on && <Check className="pop-in absolute inset-0 m-auto h-4 w-4 text-white drop-shadow" aria-hidden />}
            </button>
          );
        })}
      </div>
      <p className="mt-2 truncate text-xs text-muted">{THEMES.find((t) => t.id === prefs.theme)?.name} · {THEMES.find((t) => t.id === prefs.theme)?.mood}</p>
    </div>
  );
}

/** Quick theme and mode switch in the top bar; everything else lives in Appearance & Themes. */
export function ThemeMenu({ showStudio = true }: { showStudio?: boolean }) {
  return (
    <Popover label="Theme" trigger={<Palette className="h-[18px] w-[18px]" />} width="w-72">
      {(close) => (
        <div className="p-3">
          <QuickThemePicker />
          {showStudio && <Link href="/settings/appearance" onClick={close} className="btn-ghost mt-3 w-full py-1.5 text-xs">Open Appearance &amp; Themes</Link>}
        </div>
      )}
    </Popover>
  );
}
