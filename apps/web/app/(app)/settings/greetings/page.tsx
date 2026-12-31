'use client';
/**
 * Settings → Greetings (admins): manage the cinematic greetings (docs/CINEMATIC_GREETINGS.md).
 * How often they may play, which categories are on, custom greetings with their own theme,
 * animation, sound, dates and roles (each previewed before saving), people's birthdays and joining
 * dates, and the built-in library that plays when no custom greeting replaces it.
 */
import clsx from 'clsx';
import { Cake, Eye, Pencil, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useMe } from '@/components/me';
import { playGreeting } from '@/components/shell/cinematic-intro';
import { ErrorBox, Field, Loading, PageHeader, Section } from '@/components/ui';
import { api, get, patch, post } from '@/lib/api';
import {
  ANIMATION_LABEL, ANIMATIONS, BUILT_IN_FESTIVALS, CATEGORIES, CATEGORY_DEFAULTS, CATEGORY_LABEL, DEFAULT_SETTINGS, FESTIVAL_TEMPLATES, fill, LIBRARY,
  SOUND_LABEL, SOUNDS, THEME_IDS, THEMES, localDate, type Category, type CustomGreeting, type GreetSettings, type Scene,
} from '@/lib/greetings';

const ROLES = [{ id: 'ADMIN', label: 'Admins' }, { id: 'PROJECT_MANAGER', label: 'Project managers' }, { id: 'SALES', label: 'Sales' }, { id: 'VIEWER', label: 'Viewers' }];
const DATED: Category[] = ['festival', 'announcement', 'appreciation'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Draft = Omit<CustomGreeting, 'id'> & { id?: string };
interface Person { id: string; name: string; role: string; birthday: string | null; joinedOn: string | null; createdOn: string }

const blank = (category: Category = 'festival'): Draft => {
  const d = CATEGORY_DEFAULTS[category];
  const today = localDate();
  return { category, theme: d.theme, animation: d.animation, sound: d.sound, eyebrow: '', title: '', subtitle: '', message: '', startsOn: DATED.includes(category) ? today : null, endsOn: null, yearly: false, roles: [], active: true };
};

function niceDate(g: Pick<CustomGreeting, 'startsOn' | 'endsOn' | 'yearly'>) {
  if (!g.startsOn) return 'Every day it applies';
  const f = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString(undefined, g.yearly ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  const range = g.endsOn && g.endsOn !== g.startsOn ? `${f(g.startsOn)} to ${f(g.endsOn)}` : f(g.startsOn);
  return g.yearly ? `${range}, every year` : range;
}

export default function GreetingsSettingsPage() {
  const me = useMe();
  const isAdmin = me?.user.role === 'ADMIN';
  const [settings, setSettings] = useState<GreetSettings | null>(null);
  const [list, setList] = useState<CustomGreeting[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    Promise.all([get<GreetSettings>('/greetings/settings'), get<CustomGreeting[]>('/greetings'), get<Person[]>('/greetings/people')])
      .then(([s, l, p]) => { setSettings({ ...DEFAULT_SETTINGS, ...s }); setList(l); setPeople(p); })
      .catch(setError);
  }, [isAdmin]);

  const who = useMemo(() => ({ first: me ? me.user.name.split(/\s+/)[0] || me.user.name : 'there', org: me?.organization.name ?? 'SampTrek' }), [me]);

  async function saveSettings(next: GreetSettings) {
    setSettings(next);
    setError(null);
    try { await api('/greetings/settings', { method: 'PUT', json: next }); flash('Settings saved'); } catch (e) { setError(e); }
  }
  function flash(t: string) { setSaved(t); setTimeout(() => setSaved(''), 2500); }

  function previewOf(g: Draft): Scene {
    return { key: 'preview', category: g.category, theme: g.theme, animation: g.animation, sound: g.sound, lines: fill({ eyebrow: g.eyebrow || 'Your opening line', title: g.title || 'Your Main Title', subtitle: g.subtitle, message: g.message }, who, { years: '3 Years', n: '4', what: g.title }), chips: [] };
  }

  async function saveDraft() {
    if (!draft) return;
    setError(null);
    const { id, ...rest } = draft;
    const body = strip(rest);
    try {
      const row = id ? await patch<CustomGreeting>(`/greetings/${id}`, body) : await post<CustomGreeting>('/greetings', body);
      setList((l) => [row, ...l.filter((x) => x.id !== row.id)]);
      setDraft(null);
      flash('Greeting saved');
    } catch (e) { setError(e); }
  }

  async function toggle(g: CustomGreeting) {
    const { id, ...rest } = g;
    try {
      const row = await patch<CustomGreeting>(`/greetings/${id}`, { ...strip(rest), active: !g.active });
      setList((l) => l.map((x) => (x.id === id ? row : x)));
    } catch (e) { setError(e); }
  }

  async function remove(g: CustomGreeting) {
    if (!window.confirm(`Delete the greeting "${g.title}"?`)) return;
    try { await api(`/greetings/${g.id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== g.id)); } catch (e) { setError(e); }
  }

  async function savePerson(p: Person, change: Partial<Pick<Person, 'birthday' | 'joinedOn'>>) {
    setPeople((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...change } : x)));
    try { await patch(`/greetings/people/${p.id}`, change); flash(`Saved for ${p.name}`); } catch (e) { setError(e); }
  }

  if (!me) return <Loading />;
  if (!isAdmin) return (<><PageHeader title="Greetings" subtitle="Cinematic greetings for your team" /><div className="card p-5 text-sm text-muted">Only admins manage greetings. You can choose your own greeting, sound and birthday in Appearance &amp; Themes.</div></>);
  if (!settings) return error ? <ErrorBox error={error} /> : <Loading />;

  const offSet = new Set(settings.disabled);

  return (
    <>
      <PageHeader
        title="Greetings"
        subtitle="Cinematic welcome, occasion and milestone greetings for your team"
        actions={<div className="flex flex-wrap gap-2"><button type="button" className="btn-ghost" onClick={() => playGreeting()}><Play className="h-4 w-4" /> Play today&rsquo;s greeting</button><button type="button" className="btn-primary" onClick={() => setDraft(blank())}><Plus className="h-4 w-4" /> New greeting</button></div>}
      />
      <div className="mb-4 space-y-2"><ErrorBox error={error} />{saved && <p className="text-sm text-ok" role="status">{saved}</p>}</div>

      <Section title="When greetings play">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Field label="Most often" hint="Each person can choose less often in Appearance & Themes.">
            <select className="input" value={settings.frequency} onChange={(e) => saveSettings({ ...settings, frequency: e.target.value as GreetSettings['frequency'] })}>
              <option value="login">Each sign-in and each new day</option>
              <option value="daily">Once a day</option>
              <option value="occasions">Occasions only</option>
              <option value="off">Off for everyone</option>
            </select>
          </Field>
          <Field label="Welcome back after" hint="Days away before the Welcome back greeting plays.">
            <input type="number" min={1} max={90} className="input" value={settings.backAfterDays} onChange={(e) => { const n = Math.min(90, Math.max(1, Number(e.target.value) || 1)); void saveSettings({ ...settings, backAfterDays: n }); }} />
          </Field>
          <Field label="Built-in festivals" hint={`Fixed dates: ${BUILT_IN_FESTIVALS.map((f) => f.lines.eyebrow.split(',')[0].replace('{first}', '').trim()).join(', ')}.`}>
            <select className="input" value={settings.builtInFestivals ? 'on' : 'off'} onChange={(e) => saveSettings({ ...settings, builtInFestivals: e.target.value === 'on' })}>
              <option value="on">On</option>
              <option value="off">Off (use only our own festival greetings)</option>
            </select>
          </Field>
        </div>
        <div className="mt-5">
          <div className="label">Categories that may play</div>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => {
              const on = !offSet.has(c);
              return (
                <button key={c} type="button" aria-pressed={on} onClick={() => saveSettings({ ...settings, disabled: on ? [...settings.disabled, c] : settings.disabled.filter((x) => x !== c) })}
                  className={clsx('rounded-full border px-3 py-1.5 text-sm transition-colors', on ? 'border-brand bg-brand/10 font-medium text-ink' : 'border-line text-muted line-through')}>
                  {CATEGORY_LABEL[c]}
                </button>
              );
            })}
          </div>
        </div>
      </Section>

      {draft && (
        <Section title={draft.id ? 'Edit greeting' : 'New greeting'} className="mt-6" actions={<div className="flex flex-wrap gap-2"><button type="button" className="btn-ghost" onClick={() => playGreeting(previewOf(draft))}><Eye className="h-4 w-4" /> Preview</button><button type="button" className="btn-ghost" onClick={() => setDraft(null)}>Cancel</button><button type="button" className="btn-primary" onClick={saveDraft}>Save greeting</button></div>}>
          {!draft.id && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">Start from a festival template:</span>
              {FESTIVAL_TEMPLATES.map((t) => (
                <button key={t.name} type="button" className="rounded-full border border-line px-3 py-1 hover:bg-sunken" onClick={() => setDraft({ ...draft, category: 'festival', theme: t.theme, ...t.lines })}>{t.name}</button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Category">
              <select className="input" value={draft.category} onChange={(e) => { const c = e.target.value as Category; const d = CATEGORY_DEFAULTS[c]; setDraft({ ...draft, category: c, theme: d.theme, animation: d.animation, sound: d.sound, startsOn: DATED.includes(c) ? draft.startsOn ?? localDate() : draft.startsOn }); }}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
            </Field>
            <Field label="Visual theme">
              <select className="input" value={draft.theme} onChange={(e) => setDraft({ ...draft, theme: e.target.value as Draft['theme'] })}>
                {THEME_IDS.map((t) => <option key={t} value={t}>{THEMES[t].label}</option>)}
              </select>
            </Field>
            <Field label="Title animation">
              <select className="input" value={draft.animation} onChange={(e) => setDraft({ ...draft, animation: e.target.value as Draft['animation'] })}>
                {ANIMATIONS.map((a) => <option key={a} value={a}>{ANIMATION_LABEL[a]}</option>)}
              </select>
            </Field>
            <Field label="Sound">
              <select className="input" value={draft.sound} onChange={(e) => setDraft({ ...draft, sound: e.target.value as Draft['sound'] })}>
                {SOUNDS.map((s) => <option key={s} value={s}>{SOUND_LABEL[s]}</option>)}
              </select>
            </Field>
            <div className="md:col-span-2"><Field label="Opening line" hint="Small capitals above the title. {first} = first name, {org} = workspace."><input className="input" maxLength={80} value={draft.eyebrow} placeholder="Happy Diwali, {first}" onChange={(e) => setDraft({ ...draft, eyebrow: e.target.value })} /></Field></div>
            <div className="md:col-span-2"><Field label="Main title"><input className="input" maxLength={90} value={draft.title} placeholder="May Light Lead the Way." onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field></div>
            <div className="md:col-span-2"><Field label="Subtitle"><input className="input" maxLength={140} value={draft.subtitle} onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })} /></Field></div>
            <div className="md:col-span-2"><Field label="Supporting message"><textarea className="input min-h-[72px]" maxLength={320} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} /></Field></div>
            <Field label={DATED.includes(draft.category) ? 'Date (or first day)' : 'From (optional)'} hint={DATED.includes(draft.category) ? undefined : 'Empty = replaces the built-in lines every day.'}>
              <input type="date" className="input" value={draft.startsOn ?? ''} onChange={(e) => setDraft({ ...draft, startsOn: e.target.value || null })} />
            </Field>
            <Field label="Last day (optional)">
              <input type="date" className="input" value={draft.endsOn ?? ''} min={draft.yearly ? undefined : draft.startsOn ?? undefined} onChange={(e) => setDraft({ ...draft, endsOn: e.target.value || null })} />
            </Field>
            <Field label="Repeat">
              <select className="input" value={draft.yearly ? 'yearly' : 'once'} onChange={(e) => setDraft({ ...draft, yearly: e.target.value === 'yearly' })}>
                <option value="once">Only these dates</option>
                <option value="yearly">Every year on these dates</option>
              </select>
            </Field>
            <Field label="Status">
              <select className="input" value={draft.active ? 'on' : 'off'} onChange={(e) => setDraft({ ...draft, active: e.target.value === 'on' })}>
                <option value="on">Published</option>
                <option value="off">Draft (not shown)</option>
              </select>
            </Field>
          </div>
          <div className="mt-4">
            <div className="label">Who sees it</div>
            <div className="flex flex-wrap gap-3 text-sm">
              {ROLES.map((r) => (
                <label key={r.id} className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={draft.roles.length === 0 || draft.roles.includes(r.id)} onChange={(e) => {
                    const all = draft.roles.length === 0 ? ROLES.map((x) => x.id) : draft.roles;
                    const next = e.target.checked ? [...new Set([...all, r.id])] : all.filter((x) => x !== r.id);
                    setDraft({ ...draft, roles: next.length === ROLES.length ? [] : next });
                  }} />
                  {r.label}
                </label>
              ))}
            </div>
          </div>
        </Section>
      )}

      <Section title="Your greetings" className="mt-6" actions={<button type="button" className="btn-ghost" onClick={() => setDraft(blank())}><Plus className="h-4 w-4" /> New greeting</button>}>
        {list.length === 0 ? (
          <p className="text-sm text-muted">No custom greetings yet. The built-in library below plays until you add your own. Add festivals with their dates, announcements, appreciation notes, or replace the morning, welcome and other everyday lines.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((g) => {
              const t = THEMES[g.theme] ?? THEMES.welcome;
              return (
                <li key={g.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="h-10 w-10 shrink-0 rounded-xl" style={{ background: `linear-gradient(135deg, ${t.sky[0]}, ${t.sky[1]}, ${t.sky[2]})` }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{g.title}</div>
                    <div className="truncate text-xs text-muted">{CATEGORY_LABEL[g.category]} · {niceDate(g)} · {g.roles.length ? g.roles.map((r) => ROLES.find((x) => x.id === r)?.label ?? r).join(', ') : 'Everyone'}</div>
                  </div>
                  <button type="button" className={clsx('rounded-full px-2.5 py-1 text-xs font-medium', g.active ? 'bg-ok/15 text-ok' : 'bg-sunken text-muted')} onClick={() => toggle(g)}>{g.active ? 'Published' : 'Draft'}</button>
                  <button type="button" className="btn-ghost" title="Preview" onClick={() => playGreeting({ key: 'preview', category: g.category, theme: g.theme, animation: g.animation, sound: g.sound, lines: fill(g, who, { years: '3 Years', n: '4', what: g.title }), chips: [] })}><Eye className="h-4 w-4" /><span className="sr-only">Preview</span></button>
                  <button type="button" className="btn-ghost" title="Edit" onClick={() => setDraft({ ...g })}><Pencil className="h-4 w-4" /><span className="sr-only">Edit</span></button>
                  <button type="button" className="btn-ghost text-bad" title="Delete" onClick={() => remove(g)}><Trash2 className="h-4 w-4" /><span className="sr-only">Delete</span></button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title={<span className="inline-flex items-center gap-1.5"><Cake className="h-4 w-4 text-brand" />Birthdays and work anniversaries</span>} className="mt-6">
        <p className="mb-3 text-sm text-muted">Only the month and day of a birthday are kept, and each person is only ever greeted about their own. People can set their own birthday in Appearance &amp; Themes. The work anniversary uses the joining date, or the date the account was created.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="py-2 pr-3">Person</th><th className="py-2 pr-3">Birthday</th><th className="py-2">Joined on</th></tr></thead>
            <tbody className="divide-y divide-line">
              {people.map((p) => {
                const m = p.birthday?.slice(0, 2) ?? '';
                const d = p.birthday?.slice(3) ?? '';
                return (
                  <tr key={p.id}>
                    <td className="py-2 pr-3"><div className="font-medium" translate="no">{p.name}</div><div className="text-xs text-muted">{ROLES.find((r) => r.id === p.role)?.label ?? p.role}</div></td>
                    <td className="py-2 pr-3">
                      <div className="flex gap-1.5">
                        <select className="input w-24" aria-label={`${p.name} birthday month`} value={m} onChange={(e) => e.target.value ? (d ? savePerson(p, { birthday: `${e.target.value}-${d}` }) : setPeople((ps) => ps.map((x) => (x.id === p.id ? { ...x, birthday: `${e.target.value}-` } : x)))) : savePerson(p, { birthday: null })}>
                          <option value="">Month</option>
                          {MONTHS.map((mm, i) => <option key={mm} value={String(i + 1).padStart(2, '0')}>{mm}</option>)}
                        </select>
                        <select className="input w-20" aria-label={`${p.name} birthday day`} value={d} disabled={!m} onChange={(e) => e.target.value && savePerson(p, { birthday: `${m}-${e.target.value}` })}>
                          <option value="">Day</option>
                          {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((dd) => <option key={dd} value={dd}>{Number(dd)}</option>)}
                        </select>
                      </div>
                    </td>
                    <td className="py-2"><input type="date" className="input w-44" value={p.joinedOn ?? ''} placeholder={p.createdOn} title={`Empty = account created ${p.createdOn}`} onChange={(e) => savePerson(p, { joinedOn: e.target.value || null })} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={<span className="inline-flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-brand" />Built-in library</span>} className="mt-6">
        <p className="mb-3 text-sm text-muted">These play when you have no custom greeting for the category. A different line is picked each day so greetings don&rsquo;t repeat. Click any line to preview it.</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {CATEGORIES.map((c) => (
            <div key={c} className="rounded-xl border border-line p-3">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{CATEGORY_LABEL[c]} · {THEMES[CATEGORY_DEFAULTS[c].theme].label}</div>
              <ul className="space-y-1">
                {LIBRARY[c].map((l, i) => (
                  <li key={i}>
                    <button type="button" className="w-full truncate text-left text-sm hover:text-brand" onClick={() => playGreeting({ key: 'preview', category: c, theme: CATEGORY_DEFAULTS[c].theme, animation: CATEGORY_DEFAULTS[c].animation, sound: CATEGORY_DEFAULTS[c].sound, lines: fill(l, who, { years: '3 Years', n: '4', what: '10,000 Completes Collected' }), chips: [] })}>
                      <Play className="mr-1 inline h-3 w-3" aria-hidden />{fill(l, who, { years: '3 Years', n: '4', what: '10,000 Completes Collected' }).title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function strip(g: Omit<CustomGreeting, 'id'> & { updatedAt?: string }) {
  const { updatedAt: _u, ...rest } = g;
  return rest;
}
