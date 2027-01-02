'use client';
import { CopyIcon } from '@/components/copy';

/** The one-time link of a console admin: emailed when email is set up, and always here to copy. */
export function OneTimeLink({ name, url, emailed }: { name: string; url: string; emailed: boolean }) {
  return (
    <div className={`mb-5 rounded-xl p-4 text-sm ${emailed ? 'bg-ok/10' : 'bg-warn/10'}`} role="status">
      <p className={`font-medium ${emailed ? 'text-ok' : 'text-warn'}`}>{emailed ? `${name} got an email with a link to choose a password.` : `The email to ${name} could not be sent. Send them this link yourself.`}</p>
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs"><span className="min-w-0 flex-1 break-all">{url}</span><CopyIcon text={url} label="link" /></div>
      <p className="mt-2 text-xs text-muted">The link works once, for 72 hours.</p>
    </div>
  );
}
