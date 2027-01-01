'use client';
import clsx from 'clsx';
import { useEffect, useState, type ReactNode } from 'react';
import { useLang } from '@/components/i18n';
import { get } from '@/lib/api';

type DocId = 'terms' | 'offers' | 'privacy';
interface Words { signup: string; note: string; login: string; links: { id: DocId; title: string; url: string }[] }
export interface SampConnectLegal { version: number; en: Words; hinglish: Words }

/**
 * SampConnect's terms on the register and sign-in pages (docs/SAMPCONNECT_CHAT.md). The words come from
 * SampConnect and are edited in MADP. undefined while loading, null when SampConnect is not connected.
 */
export function useSampConnectLegal(reload = 0) {
  const [legal, setLegal] = useState<SampConnectLegal | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    get<{ legal: SampConnectLegal | null }>('/public/sampconnect-legal').then((r) => on && setLegal(r.legal)).catch(() => on && setLegal(null));
    return () => { on = false; };
  }, [reload]);
  return legal;
}

/** Hinglish for people who use SampTrek in Hindi, English for everybody else. */
const useWords = (legal: SampConnectLegal) => (useLang() === 'hi' ? legal.hinglish : legal.en);

const DocLink = ({ link }: { link: Words['links'][number] }) => (
  <a href={link.url} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">{link.title}</a>
);

/** The box at sign-up. Never ticked for the person. */
export function LegalConsent({ legal, appName, checked, onChange, invalid }: { legal: SampConnectLegal; appName: string; checked: boolean; onChange: (v: boolean) => void; invalid?: boolean }) {
  const w = useWords(legal);
  // "{terms}" and the others become links; everything between them stays text.
  const text: ReactNode[] = w.signup.split(/\{(terms|offers|privacy)\}/).map((part, i) => {
    const link = i % 2 ? w.links.find((l) => l.id === part) : undefined;
    return link ? <DocLink key={i} link={link} /> : part;
  });
  return (
    <div translate="no" data-testid="sampconnect-consent" className={clsx('rounded-2xl border p-4', invalid ? 'border-bad' : 'border-line')}>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[rgb(var(--brand))]" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={invalid || undefined} aria-describedby="sampconnect-consent-note" />
        <span>{text}</span>
      </label>
      <p id="sampconnect-consent-note" className="ml-[26px] mt-1.5 text-xs text-muted">{w.note.replace('{app}', appName)}</p>
    </div>
  );
}

/** Under the sign-in card: what applies to chat, and where to read it. */
export function LegalLoginNote({ legal, appName }: { legal: SampConnectLegal; appName: string }) {
  const w = useWords(legal);
  return (
    <div translate="no" data-testid="sampconnect-login" className="mx-auto max-w-md text-xs text-muted">
      <p>{w.login.replace('{app}', appName)}</p>
      <p className="mt-1 flex flex-wrap justify-center gap-x-3 gap-y-1">{w.links.map((l) => <DocLink key={l.id} link={l} />)}</p>
    </div>
  );
}
