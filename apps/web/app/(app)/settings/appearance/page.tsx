'use client';
import { LOOKS } from '@/components/story/look';
import clsx from 'clsx';
import { Check, Eye, Film, Info, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MODES } from '@/components/shell/theme-menu';
import { useTheme } from '@/components/theme';
import { OutcomeChip, PageHeader, Progress, Section } from '@/components/ui';
import { applyPreferences, FAMILIES, THEMES, type Backdrop, type Family, type Preferences, type ThemeId } from '@/lib/theme';
import { themeSwatch } from '@/components/shell/theme-menu';
import { INTRO_PLAY_EVENT } from '@/components/shell/cinematic-intro';
import { Label } from '@/components/help';

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="inline-flex flex-wrap gap-1 rounded-lg bg-sunken p-1" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} title={o.hint} onClick={() => onChange(o.id)}
            className={clsx('rounded-md px-3 py-1.5 text-sm transition-colors duration-[var(--dur)]', value === o.id ? 'bg-panel font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Slider({ label, value, min = 0, max = 100, unit = '%', onChange }: { label: string; value: number; min?: number; max?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="label flex justify-between"><span>{label}</span><span className="tabular-nums">{value}{unit}</span></span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[rgb(var(--brand))]" />
    </label>
  );
}

function ColourField({ label, value, fallback, onChange }: { label: string; value: string | null; fallback: string; onChange: (v: string | null) => void }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={label} value={value ?? fallback} onChange={(e) => onChange(e.target.value)} className="h-9 w-12 cursor-pointer rounded-md border border-line bg-panel p-1" />
        <code className="text-xs text-muted">{(value ?? fallback).toUpperCase()}</code>
        {value ? <button className="text-xs text-brand hover:underline" onClick={() => onChange(null)}>Use theme colour</button> : <span className="text-xs text-muted">from theme</span>}
      </div>
    </div>
  );
}

/** Accent pairs people can apply in one click (each a primary and secondary accent). */
const ACCENT_PAIRS: { name: string; a: string; b: string }[] = [
  { name: 'Electric', a: '#6d28d9', b: '#2563eb' },
  { name: 'Candy', a: '#be185d', b: '#7c3aed' },
  { name: 'Lagoon', a: '#0f766e', b: '#0369a1' },
  { name: 'Ember', a: '#c2410c', b: '#be123c' },
  { name: 'Forest', a: '#15803d', b: '#0f766e' },
  { name: 'Royal', a: '#1d4ed8', b: '#9333ea' },
];

const BACKDROPS: { id: Backdrop; label: string; hint: string }[] = [
  { id: 'aurora', label: 'Aurora', hint: 'Slow drifting light in your theme colours' },
  { id: 'mesh', label: 'Mesh', hint: 'A still gradient mesh' },
  { id: 'grid', label: 'Grid', hint: 'Futuristic floor with a horizon glow' },
  { id: 'plain', label: 'Plain', hint: 'Just the background colour' },
];

function BackdropPreview({ id }: { id: Backdrop }) {
  if (id === 'plain') return <div className="h-full w-full bg-bg" />;
  if (id === 'grid') {
    return (
      <div className="relative h-full w-full overflow-hidden bg-bg">
        <div className="absolute inset-x-0 bottom-0 h-2/3" style={{ backgroundImage: 'linear-gradient(rgb(var(--brand) / 0.35) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--brand) / 0.35) 1px, transparent 1px)', backgroundSize: '14px 14px', transform: 'perspective(120px) rotateX(55deg)', transformOrigin: '50% 100%' }} />
        <div className="absolute inset-x-0 top-1/4 h-1/3" style={{ background: 'radial-gradient(50% 60% at 50% 100%, rgb(var(--accent2) / 0.5), transparent 70%)' }} />
      </div>
    );
  }
  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      <span className={clsx('absolute -left-4 -top-6 h-20 w-20 rounded-full bg-brand blur-xl', id === 'aurora' ? 'opacity-60 ill-float' : 'opacity-40')} />
      <span className={clsx('absolute -right-4 top-2 h-16 w-16 rounded-full bg-accent2 blur-xl', id === 'aurora' ? 'opacity-60 ill-float-slow' : 'opacity-40')} />
      <span className="absolute bottom-[-24px] left-1/3 h-16 w-16 rounded-full bg-accent3 opacity-50 blur-xl" />
    </div>
  );
}

export default function ThemeStudio() {
  const { prefs, update, reset, adjusted, saving } = useTheme();
  const [confirmReset, setConfirmReset] = useState(false);
  const [family, setFamily] = useState<Family | 'all'>('all');
  const [preview, setPreview] = useState<ThemeId | null>(null);
  const theme = THEMES.find((t) => t.id === prefs.theme) ?? THEMES[0];
  const dark = prefs.mode === 'dark' || (prefs.mode === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const pal = dark ? theme.dark : theme.light;
  const set = <K extends keyof Preferences>(k: K) => (v: Preferences[K]) => update({ [k]: v } as Partial<Preferences>);

  // Preview a theme across the whole app without saving it; leaving the page or Cancel puts yours back.
  useEffect(() => { if (preview) applyPreferences({ ...prefs, theme: preview, accent: null, accent2: null }); }, [preview, prefs]);
  useEffect(() => () => applyPreferences(prefs), [prefs]);
  const cancelPreview = () => { setPreview(null); applyPreferences(prefs); };
  const applyPreview = () => { if (preview) update({ theme: preview, accent: null, accent2: null }); setPreview(null); };
  const previewed = THEMES.find((t) => t.id === preview);
  const shown = THEMES.filter((t) => family === 'all' || t.family === family);

  return (
    <>
      <PageHeader
        title="Appearance & Themes"
        subtitle={<>Your personal look, vibe and motion. Changes apply instantly and are saved to your profile{saving ? '…' : '.'} Other people in your organization keep their own.</>}
        actions={
          confirmReset ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted">Reset everything?</span>
              <button className="btn-danger py-1.5" onClick={async () => { await reset(); setConfirmReset(false); }}>Reset</button>
              <button className="btn-ghost py-1.5" onClick={() => setConfirmReset(false)}>Cancel</button>
            </div>
          ) : (
            <button className="btn-ghost" onClick={() => setConfirmReset(true)}><RotateCcw className="h-4 w-4" /> Reset to defaults</button>
          )
        }
      />

      {previewed && (
        <div className="anim-pop sticky top-20 z-30 mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-brand/40 bg-panel/90 p-3 shadow-xl backdrop-blur" role="status">
          <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: themeSwatch(previewed, dark) }} aria-hidden />
          <div className="min-w-0 flex-1 text-sm"><b>Previewing {previewed.name}</b> <span className="text-muted">· the whole app shows it. Nothing is saved until you apply.</span></div>
          <button className="btn-primary" onClick={applyPreview}><Check className="h-4 w-4" /> Apply theme</button>
          <button className="btn-ghost" onClick={cancelPreview}><X className="h-4 w-4" /> Cancel</button>
        </div>
      )}

      {adjusted.length > 0 && (
        <div className="mb-5 flex gap-2 rounded-lg border border-info/30 bg-info/10 p-3 text-sm text-ink" role="status">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />
          <div>{adjusted.map((a) => <p key={a}>{a}</p>)}</div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Section title="Mode">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Mode">
              {MODES.map((m) => {
                const on = prefs.mode === m.id;
                const look = m.id === 'light' ? theme.light : m.id === 'dark' ? theme.dark : null;
                return (
                  <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => update({ mode: m.id })}
                    className={clsx('lift overflow-hidden border text-left', on ? 'border-brand ring-2 ring-brand/30' : 'border-line')} style={{ borderRadius: 'var(--radius)' }}>
                    <div className="flex h-16" aria-hidden style={look ? { background: look.bg } : { background: `linear-gradient(90deg, ${theme.light.bg} 50%, ${theme.dark.bg} 50%)` }}>
                      <div className="w-1/4" style={{ background: look?.sidebar ?? `linear-gradient(90deg, ${theme.light.sidebar} 50%, ${theme.dark.sidebar} 50%)` }} />
                      <div className="flex flex-1 flex-col justify-center gap-1.5 px-3">
                        <div className="h-2 w-3/4 rounded-full" style={{ background: `linear-gradient(90deg, ${(look ?? theme.light).brand}, ${(look ?? theme.dark).accent2})` }} />
                        <div className="h-2 w-1/2 rounded-full" style={{ background: (look ?? theme.dark).accent3 }} />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 bg-panel px-3 py-2 text-sm font-medium"><m.icon className="h-4 w-4 text-muted" aria-hidden />{m.label}{m.id === 'system' && <span className="text-xs font-normal text-muted">follows your device</span>}{on && <Check className="ml-auto h-4 w-4 text-brand" />}</div>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Themes" actions={<span className="text-xs text-muted">{THEMES.length} themes · click Preview to try one first</span>}>
            <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Theme families">
              {[{ id: 'all' as const, label: 'All' }, ...FAMILIES].map((f) => (
                <button key={f.id} type="button" role="tab" aria-selected={family === f.id} onClick={() => setFamily(f.id)} title={'hint' in f ? f.hint : undefined}
                  className={clsx('rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-[var(--dur)]', family === f.id ? 'border-transparent bg-neon' : 'border-line text-muted hover:text-ink')}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" role="radiogroup" aria-label="Theme">
              {shown.map((t) => {
                const p = dark ? t.dark : t.light;
                const on = prefs.theme === t.id;
                return (
                  <div key={t.id} className={clsx('lift group overflow-hidden border', on ? 'border-brand ring-2 ring-brand/30' : 'border-line', preview === t.id && 'ring-2 ring-accent2/60')} style={{ borderRadius: 'var(--radius)' }}>
                    <button type="button" role="radio" aria-checked={on} onClick={() => { setPreview(null); update({ theme: t.id, accent: null, accent2: null }); }} className="block w-full text-left" aria-label={`Use ${t.name}`}>
                      <div className="relative flex h-24 overflow-hidden" style={{ background: p.bg }} aria-hidden>
                        <div className="absolute inset-0 opacity-70" style={{ background: `radial-gradient(70% 90% at 100% 0%, ${p.accent3}66, transparent 60%), radial-gradient(60% 80% at 30% 120%, ${p.accent2}55, transparent 60%)` }} />
                        <div className="relative w-1/4" style={{ background: p.sidebar }}>
                          <div className="mx-2 mt-3 h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${p.brand}, ${p.accent2})` }} />
                          <div className="mx-2 mt-1.5 h-1.5 w-2/3 rounded-full bg-white/30" />
                          <div className="mx-2 mt-1.5 h-1.5 w-1/2 rounded-full bg-white/20" />
                        </div>
                        <div className="relative flex flex-1 flex-col justify-center gap-2 px-3">
                          <div className="flex gap-1.5">
                            <span className="h-6 w-6 rounded-lg" style={{ background: `linear-gradient(135deg, ${p.brand}, ${p.accent2})` }} />
                            <span className="h-6 flex-1 rounded-lg" style={{ background: p.panel, boxShadow: `0 4px 12px -6px ${p.brand}` }} />
                          </div>
                          <div className="h-2 w-3/4 rounded-full" style={{ background: `linear-gradient(90deg, ${p.brand}, ${p.accent2}, ${p.accent3})` }} />
                          <div className="flex gap-1">{[p.brand, p.accent2, p.accent3].map((c) => <span key={c} className="h-3 w-3 rounded-full" style={{ background: c }} />)}</div>
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center justify-between gap-2 bg-panel px-3 py-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 truncate text-sm font-semibold">{t.name}{on && <Check className="h-4 w-4 shrink-0 text-brand" aria-label="In use" />}</div>
                        <div className="text-xs text-muted">{t.mood} · {FAMILIES.find((f) => f.id === t.family)?.label}</div>
                      </div>
                      {!on && <button type="button" className="btn-ghost shrink-0 px-2.5 py-1 text-xs" onClick={() => setPreview(t.id)}><Eye className="h-3.5 w-3.5" /> Preview</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>

          <Section title="Background scene">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="radiogroup" aria-label="Background scene">
              {BACKDROPS.map((b) => {
                const on = prefs.backdrop === b.id;
                return (
                  <button key={b.id} type="button" role="radio" aria-checked={on} onClick={() => update({ backdrop: b.id })} title={b.hint}
                    className={clsx('lift overflow-hidden border text-left', on ? 'border-brand ring-2 ring-brand/30' : 'border-line')} style={{ borderRadius: 'var(--radius)' }}>
                    <div className="h-16" aria-hidden><BackdropPreview id={b.id} /></div>
                    <div className="bg-panel px-3 py-2"><div className="flex items-center gap-1 text-sm font-medium">{b.label}{on && <Check className="ml-auto h-4 w-4 text-brand" />}</div><div className="truncate text-[11px] text-muted">{b.hint}</div></div>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Colours">
            <div className="label">Accent pairs</div>
            <div className="mb-5 flex flex-wrap gap-2">
              {ACCENT_PAIRS.map((c) => {
                const on = prefs.accent === c.a && prefs.accent2 === c.b;
                return (
                  <button key={c.name} type="button" onClick={() => update({ accent: c.a, accent2: c.b })} aria-pressed={on}
                    className={clsx('lift flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-medium', on ? 'border-brand ring-2 ring-brand/30' : 'border-line')}>
                    <span className="h-6 w-6 rounded-full" style={{ background: `linear-gradient(135deg, ${c.a}, ${c.b})` }} aria-hidden />{c.name}
                  </button>
                );
              })}
              {(prefs.accent || prefs.accent2) && <button type="button" className="text-xs text-brand hover:underline" onClick={() => update({ accent: null, accent2: null })}>Use theme colours</button>}
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <ColourField label="Primary accent" value={prefs.accent} fallback={pal.brand} onChange={set('accent')} />
              <ColourField label="Secondary accent" value={prefs.accent2} fallback={pal.accent2} onChange={set('accent2')} />
              <ColourField label="Application background" value={prefs.background} fallback={pal.bg} onChange={set('background')} />
              <ColourField label="Card background" value={prefs.card} fallback={pal.panel} onChange={set('card')} />
            </div>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Segmented label="Sidebar" value={prefs.sidebar} onChange={set('sidebar')} options={[{ id: 'theme', label: 'Theme' }, { id: 'panel', label: 'Light card' }, { id: 'contrast', label: 'High contrast' }]} />
              <Segmented label="Chart palette" value={prefs.chartPalette} onChange={set('chartPalette')} options={[{ id: 'theme', label: 'Theme' }, { id: 'ocean', label: 'Ocean' }, { id: 'vivid', label: 'Vivid' }, { id: 'mono', label: 'Mono' }]} />
              <Slider label="Border intensity" value={prefs.borderIntensity} onChange={set('borderIntensity')} />
              <Slider label="Gradient intensity" value={prefs.gradientIntensity} onChange={set('gradientIntensity')} />
              <Slider label="Glass effect (top bar, menus, panels)" value={prefs.glass} onChange={set('glass')} />
            </div>
            <p className="mt-4 text-xs text-muted">Text colours are checked against WCAG 2.2 AA. If a colour you pick would be hard to read, SampTrek adjusts the text shade and tells you.</p>
          </Section>

          <Section title="Layout and comfort">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Segmented label="Font size" value={prefs.fontSize} onChange={set('fontSize')} options={[{ id: 'sm', label: 'Small' }, { id: 'md', label: 'Default' }, { id: 'lg', label: 'Large' }, { id: 'xl', label: 'Extra large' }]} />
              <Segmented label="Density" value={prefs.density} onChange={set('density')} options={[{ id: 'compact', label: 'Compact' }, { id: 'comfortable', label: 'Comfortable' }, { id: 'spacious', label: 'Spacious' }]} />
              <Slider label="Corner radius" value={prefs.radius} min={0} max={24} unit="px" onChange={set('radius')} />
              <Segmented label="Sidebar width" value={prefs.sidebarCollapsed ? 'compact' : 'expanded'} onChange={(v) => update({ sidebarCollapsed: v === 'compact' })} options={[{ id: 'expanded', label: 'Expanded' }, { id: 'compact', label: 'Icons only' }]} />
            </div>
          </Section>

          <Section title="Motion and welcome intro">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div>
                <Segmented label="Animation level" value={prefs.motion} onChange={set('motion')} options={[
                  { id: 'essential', label: 'Essential', hint: 'No animation, fastest response' },
                  { id: 'refined', label: 'Refined', hint: 'Short transitions and feedback (default)' },
                  { id: 'cinematic', label: 'Cinematic', hint: 'Richer, slower transitions' },
                ]} />
                <p className="mt-3 text-sm text-muted">
                  {prefs.motion === 'essential' ? 'No transitions or animations. Everything responds instantly.' : prefs.motion === 'refined' ? 'Short transitions on pages, menus and buttons. Nothing ever waits for an animation.' : 'Longer, richer transitions on pages, panels and charts. Typing and saving are never delayed.'}
                  {' '}If your device asks for reduced motion, SampTrek follows it whatever you choose here.
                </p>
              </div>
              <div>
                <Segmented label="Cinematic welcome after signing in" value={prefs.intro} onChange={set('intro')} options={[
                  { id: 'every', label: 'Every sign-in' },
                  { id: 'daily', label: 'Once a day' },
                  { id: 'off', label: 'Off' },
                ]} />
                <p className="mt-3 text-sm text-muted">About eight seconds: your greeting and today&rsquo;s numbers, with a Skip button the whole time.</p>
                <button type="button" className="btn-ghost mt-3" onClick={() => window.dispatchEvent(new Event(INTRO_PLAY_EVENT))}><Play className="h-4 w-4" /> Play it now</button>
              </div>
              <div className="lg:col-span-2">
                <Segmented label="Dashboard design" value={prefs.dashboardLook} onChange={set('dashboardLook')} options={LOOKS.map((l) => ({ id: l.id, label: l.label, hint: l.hint }))} />
                <p className="mt-3 text-sm text-muted">How the client, vendor, project and home dashboards look for you. You can also switch it at the top of any dashboard.</p>
              </div>
            </div>
          </Section>
        </div>

        <div className="xl:sticky xl:top-20 xl:self-start">
          <Section title={<span className="inline-flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-brand" />Live preview</span>}>
            <div className="space-y-4">
              <div className="flex overflow-hidden border border-line" style={{ borderRadius: 'var(--radius)' }}>
                <div className="neon-rail w-28 space-y-1.5 bg-sidebar p-2.5 text-[11px] text-sidebar-muted">
                  <div className="font-semibold text-sidebar-ink">SampTrek</div>
                  <div className="nav-item flex items-center gap-1.5 rounded-lg px-1.5 py-1" aria-current="page" data-section="projects"><Film className="h-3 w-3" />Projects</div>
                  <div className="px-1.5" data-section="reports">Reports</div>
                  <div className="px-1.5" data-section="vendors">Vendors</div>
                </div>
                <div className="flex-1 space-y-2 bg-bg p-3">
                  <div className="card accent-edge p-3">
                    <div className="text-[11px] text-muted">Completes</div>
                    <div className="text-lg font-semibold tabular-nums">1,284</div>
                    <div className="mt-1 flex h-8 items-end gap-1" aria-hidden>
                      {[40, 65, 50, 80, 72, 95, 60].map((h, i) => <div key={i} className="flex-1 rounded-t-[3px] bg-gradient-to-t from-chart-1 to-accent3" style={{ height: `${h}%`, opacity: i === 5 ? 1 : 0.75 }} />)}
                    </div>
                  </div>
                </div>
              </div>
              <div className="overflow-hidden border border-line" style={{ borderRadius: 'var(--radius)' }}>
                <table className="w-full">
                  <thead className="bg-sunken/60"><tr><th className="th">UID</th><th className="th">Status</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    <tr><td className="td font-mono text-xs">DEMO-A-US-001</td><td className="td"><OutcomeChip status="COMPLETE" /></td></tr>
                    <tr><td className="td font-mono text-xs">DEMO-A-US-002</td><td className="td"><OutcomeChip status="QUOTA_FULL" /></td></tr>
                    <tr><td className="td font-mono text-xs">DEMO-B-GB-003</td><td className="td"><OutcomeChip status="SECURITY_REJECT" /></td></tr>
                  </tbody>
                </table>
              </div>
              <label className="block">
                <Label>Sample field</Label>
                <input className="input" placeholder="Type to try the focus ring" />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn-primary">Primary</button>
                <button className="btn-ghost">Secondary</button>
                <a className="text-sm text-brand hover:underline" href="#preview">A link</a>
              </div>
              <Progress value={36} max={50} />
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}
