'use client';
import clsx from 'clsx';
import { Check } from 'lucide-react';

/** The same rules the API checks, shown while typing. */
export function passwordProblems(p: string, confirm: string) {
  return [
    { ok: p.length >= 10, text: 'At least 10 characters' },
    { ok: p.length > 0 && !/^\d+$/.test(p), text: 'Not only digits' },
    { ok: p.length > 0 && p === confirm, text: 'Both entries match' },
  ];
}

/** A rough strength score 0-4 from length and the kinds of characters used. Advice only; the rules above decide. */
export function passwordStrength(p: string) {
  if (!p) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  let score = p.length >= 14 ? 2 : p.length >= 10 ? 1 : 0;
  score += kinds >= 3 ? 2 : kinds === 2 ? 1 : 0;
  if (/^(.)\1+$/.test(p) || /^(?:password|qwerty|123456)/i.test(p)) score = 0;
  return Math.min(4, score);
}
const STRENGTH = [
  { label: 'Too weak', cls: 'bg-bad', text: 'text-bad' },
  { label: 'Weak', cls: 'bg-bad', text: 'text-bad' },
  { label: 'Fair', cls: 'bg-warn', text: 'text-warn' },
  { label: 'Good', cls: 'bg-info', text: 'text-info' },
  { label: 'Strong', cls: 'bg-ok', text: 'text-ok' },
];

export function PasswordRules({ password, confirm }: { password: string; confirm: string }) {
  const score = passwordStrength(password);
  const st = STRENGTH[score];
  return (
    <div className="space-y-2">
    {password && (
      <div className="field-msg" aria-live="polite">
        <div className="flex gap-1" aria-hidden>
          {[1, 2, 3, 4].map((i) => <span key={i} className={clsx('h-1.5 flex-1 rounded-full transition-colors duration-[var(--dur-slow)]', i <= Math.max(1, score) ? st.cls : 'bg-line')} />)}
        </div>
        <p className={clsx('mt-1 text-xs font-medium', st.text)}>Password strength: {st.label}{score < 3 ? '. Longer, with capitals, numbers or symbols, is stronger.' : ''}</p>
      </div>
    )}
    <ul className="space-y-1 text-xs">
      {passwordProblems(password, confirm).map((r) => (
        <li key={r.text} className={clsx('flex items-center gap-1.5', r.ok ? 'text-ok' : 'text-muted')}><Check className={clsx('h-3.5 w-3.5', !r.ok && 'opacity-30')} />{r.text}</li>
      ))}
    </ul>
    </div>
  );
}
