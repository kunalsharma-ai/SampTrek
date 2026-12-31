'use client';
/**
 * Appearance & Themes → Greetings: each person's own greeting choices (docs/CINEMATIC_GREETINGS.md).
 * When greetings play, occasions, sound and volume, their birthday, Replay and a preview of every theme.
 */
import clsx from 'clsx';
import { Cake, Play, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMe } from '@/components/me';
import { playGreeting } from '@/components/shell/cinematic-intro';
import { useTheme } from '@/components/theme';
import { api, get } from '@/lib/api';
import { CATEGORY_DEFAULTS, CATEGORY_LABEL, sampleScene, THEMES, type Category } from '@/lib/greetings';
import { playCue, unlockSound } from '@/lib/greeting-sound';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PREVIEW: Category[] = ['morning', 'afternoon', 'evening', 'night', 'first', 'back', 'birthday', 'anniversary', 'festival', 'achievement', 'appreciation', 'announcement'];

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="inline-flex flex-wrap gap-1 rounded-lg bg-sunken p-1" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
            className={clsx('rounded-md px-3 py-1.5 text-sm transition-colors', value === o.id ? 'bg-panel font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MyGreetings() {
  const me = useMe();
  const { prefs, update } = useTheme();
  const [birthday, setBirthday] = useState<{ m: string; d: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const staff = !!me && me.user.role !== 'CLIENT_USER' && me.user.role !== 'VENDOR_USER';

  useEffect(() => {
    if (!staff) return;
    get<{ birthday: string | null }>('/greetings/me').then((r) => setBirthday(r.birthday ? { m: r.birthday.slice(0, 2), d: r.birthday.slice(3) } : { m: '', d: '' })).catch(() => setBirthday({ m: '', d: '' }));
  }, [staff]);

  async function saveBirthday(next: { m: string; d: string }) {
    setBirthday(next);
    setSaved(false);
    if ((next.m && !next.d) || (!next.m && next.d)) return;
    await api('/greetings/me', { method: 'PUT', json: { birthday: next.m && next.d ? `${next.m}-${next.d}` : null } }).then(() => setSaved(true)).catch(() => undefined);
  }

  async function testSound() {
    await unlockSound();
    if (prefs.greetSound !== 'on') update({ greetSound: 'on' });
    playCue('chime', 'open', prefs.greetVolume);
    setTimeout(() => playCue('celebrate', 'title', prefs.greetVolume), 500);
  }

  if (!me) return null;
  const who = { first: me.user.name.split(/\s+/)[0] || me.user.name, org: me.organization.name };
  const days = Array.from({ length: birthday?.m === '02' ? 29 : ['04', '06', '09', '11'].includes(birthday?.m ?? '') ? 30 : 31 }, (_, i) => String(i + 1).padStart(2, '0'));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <Choice label="Cinematic greeting" value={prefs.intro} onChange={(v) => update({ intro: v })} options={[{ id: 'every', label: 'Every sign-in' }, { id: 'daily', label: 'Once a day' }, { id: 'off', label: 'Off' }]} />
          <p className="mt-2 text-sm text-muted">A short animated story (about 12 seconds, Skip any time) with your greeting and today&rsquo;s real numbers. It never repeats when you refresh or move between pages.</p>
        </div>
        <div>
          <Choice label="Birthdays, anniversaries, festivals and milestones" value={prefs.greetOccasions ? 'on' : 'off'} onChange={(v) => update({ greetOccasions: v === 'on' })} options={[{ id: 'on', label: 'Celebrate them' }, { id: 'off', label: 'Skip them' }]} />
          <p className="mt-2 text-sm text-muted">Each occasion plays once on its day, even when the everyday greeting is off.</p>
        </div>
        <div>
          <Choice label="Greeting sound" value={prefs.greetSound === 'on' ? 'on' : 'off'} onChange={(v) => update({ greetSound: v })} options={[{ id: 'on', label: 'On' }, { id: 'off', label: 'Off' }]} />
          <p className="mt-2 text-sm text-muted">Short, quiet, original sounds made in your browser. Nothing plays until you turn it on, and only one sound plays at a time.</p>
        </div>
        <div>
          <label className="block">
            <span className="label flex justify-between"><span>Greeting volume</span><span className="tabular-nums">{prefs.greetVolume}%</span></span>
            <input type="range" min={0} max={100} value={prefs.greetVolume} onChange={(e) => update({ greetVolume: Number(e.target.value) })} className="w-full accent-[rgb(var(--brand))]" />
          </label>
          <button type="button" className="btn-ghost mt-2" onClick={testSound}><Volume2 className="h-4 w-4" /> Test sound</button>
        </div>
      </div>

      {staff && birthday && (
        <div>
          <div className="label flex items-center gap-1.5"><Cake className="h-4 w-4 text-brand" aria-hidden /> Your birthday (for your birthday greeting)</div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-40" aria-label="Birthday month" value={birthday.m} onChange={(e) => saveBirthday({ m: e.target.value, d: birthday.d && Number(birthday.d) <= 31 ? birthday.d : '' })}>
              <option value="">Month</option>
              {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}
            </select>
            <select className="input w-24" aria-label="Birthday day" value={birthday.d} onChange={(e) => saveBirthday({ m: birthday.m, d: e.target.value })}>
              <option value="">Day</option>
              {days.map((d) => <option key={d} value={d}>{Number(d)}</option>)}
            </select>
            {(birthday.m || birthday.d) && <button type="button" className="btn-ghost" onClick={() => saveBirthday({ m: '', d: '' })}>Clear</button>}
            {saved && <span className="text-sm text-ok">Saved</span>}
          </div>
          <p className="mt-1 text-xs text-muted">Only the month and day are kept. Only you are greeted with it; your admin can see it in Settings → Greetings.</p>
        </div>
      )}

      <div>
        <div className="label">Watch them</div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => playGreeting()}><Play className="h-4 w-4" /> Replay today&rsquo;s greeting</button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {PREVIEW.map((c) => {
            const t = THEMES[CATEGORY_DEFAULTS[c].theme];
            return (
              <button key={c} type="button" onClick={() => playGreeting(sampleScene(c, who))}
                className="group relative min-w-0 overflow-hidden rounded-xl p-3 text-left text-white shadow-sm transition-transform hover:-translate-y-0.5"
                style={{ background: `linear-gradient(135deg, ${t.sky[0]}, ${t.sky[1]} 60%, ${t.sky[2]})` }}>
                <span className="block truncate text-[11px] font-semibold uppercase tracking-wider opacity-80">{t.label}</span>
                <span className="mt-0.5 block truncate text-sm font-semibold">{CATEGORY_LABEL[c]}</span>
                <Play className="absolute bottom-2 right-2 h-4 w-4 opacity-70 transition-opacity group-hover:opacity-100" aria-hidden />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
