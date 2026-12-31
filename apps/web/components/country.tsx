import clsx from 'clsx';
import { callingCode } from '@/lib/calling-codes';
import { countryName, flag } from '@/lib/countries';

/**
 * A country shown the same way everywhere in SampTrek: flag, full name and calling code
 * ("🇮🇳 India +91"). `compact` keeps the flag and ISO code (for narrow table cells) with the full
 * name and calling code in the tooltip; `calling={false}` hides the calling code.
 */
export function Country({ code, compact, calling = true, className, extra }: { code: string | null | undefined; compact?: boolean; calling?: boolean; className?: string; extra?: string }) {
  if (!code) return <span className="text-muted">—</span>;
  const name = countryName(code);
  const cc = callingCode(code);
  return (
    <span className={clsx('country-tag', className)} title={`${name}${cc ? ` · ${cc}` : ''}${extra ? ` · ${extra}` : ''}`}>
      <span className="flag" aria-hidden>{flag(code)}</span>
      <span className="country-name">{compact ? code.toUpperCase() : name}</span>
      {calling && !compact && cc && <span className="country-dial">{cc}</span>}
    </span>
  );
}

/** "🇮🇳 India (+91)": for option text, titles and other plain-text places. */
export function countryLabel(code: string, opts: { calling?: boolean } = {}) {
  if (!code) return '';
  const cc = callingCode(code);
  return `${flag(code)} ${countryName(code)}${opts.calling !== false && cc ? ` (${cc})` : ''}`;
}
