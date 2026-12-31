'use client';
import clsx from 'clsx';
import { AlertCircle, Check, Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

export type FieldState = 'idle' | 'ok' | 'bad';

/**
 * A sign-in / register field with live validation (docs/EXPERIENCE_REDESIGN.md): green border and an
 * animated tick when the value is good, red border, a warning icon and a message when it is not.
 * Colour is never the only signal: there is always an icon and words, and the message is linked to
 * the input for screen readers. Password fields get a show / hide button and a Caps Lock warning.
 */
export function AuthField({
  label, icon: Icon, state = 'idle', message, hint, extra, type = 'text', className, ...input
}: { label: ReactNode; icon?: LucideIcon; state?: FieldState; message?: ReactNode; hint?: ReactNode; extra?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const password = type === 'password';
  const msgId = `${id}-msg`;
  return (
    <div className={className}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-muted">{label}</label>
        {extra}
      </div>
      <div className="relative">
        {Icon && <Icon className={clsx('pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 transition-colors duration-[var(--dur)]', state === 'bad' ? 'text-bad' : state === 'ok' ? 'text-ok' : 'text-muted')} aria-hidden />}
        <input
          id={id}
          {...input}
          type={password && show ? 'text' : type}
          data-state={state === 'idle' ? undefined : state}
          aria-invalid={state === 'bad' || undefined}
          aria-describedby={message || hint ? msgId : undefined}
          onKeyUp={(e) => { if (password) setCaps(e.getModifierState?.('CapsLock') ?? false); input.onKeyUp?.(e); }}
          className={clsx('input h-11', Icon && 'pl-10', password ? 'pr-20' : 'pr-10')}
        />
        <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {state === 'ok' && (
            <span className="pop-in grid h-6 w-6 place-items-center rounded-full bg-ok text-white" aria-hidden>
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5"><path className="check-draw" d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
          )}
          {state === 'bad' && <AlertCircle className="pop-in h-5 w-5 text-bad" aria-hidden />}
          {password && (
            <button type="button" onClick={() => setShow(!show)} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          )}
        </span>
      </div>
      {(message || hint || (password && caps)) && (
        <div id={msgId} className="field-msg mt-1.5 space-y-0.5 text-xs" aria-live="polite">
          {message && <p className={clsx('flex items-start gap-1', state === 'bad' ? 'text-bad' : state === 'ok' ? 'text-ok' : 'text-muted')}>{state === 'ok' ? <Check className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> : state === 'bad' ? <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> : null}<span>{message}</span></p>}
          {!message && hint && <p className="text-muted">{hint}</p>}
          {password && caps && <p className="text-warn">Caps Lock is on.</p>}
        </div>
      )}
    </div>
  );
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
