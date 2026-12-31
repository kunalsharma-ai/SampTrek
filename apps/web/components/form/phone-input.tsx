'use client';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { callingCode, countryOfPhone } from '@/lib/calling-codes';
import { COUNTRIES, flag } from '@/lib/countries';
import { Select } from './select';

/** The country of the browser's language (en-IN → IN), for a phone field's first country. */
function browserCountry(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    if (region && COUNTRIES.some((c) => c.code === region)) return region;
  } catch { /* old browser */ }
  return 'IN';
}

/**
 * Phone number with a country picker (flag, country name and calling code). Saves one string such
 * as "+91 98765 43210", so the API and older numbers keep working; a number typed with its own "+"
 * code picks the country by itself.
 */
export function PhoneInput({ value, onChange, defaultCountry, id, placeholder, disabled, className, invalid, maxLength = 40, ...aria }: {
  value: string; onChange: (v: string) => void; defaultCountry?: string | null; id?: string; placeholder?: string; disabled?: boolean; className?: string; invalid?: boolean; maxLength?: number;
  'aria-describedby'?: string; 'aria-invalid'?: boolean;
}) {
  const fromValue = value?.trim().startsWith('+') ? countryOfPhone(value, defaultCountry) : null;
  const [picked, setPicked] = useState<string>(() => fromValue ?? defaultCountry ?? browserCountry());
  const country = fromValue ?? picked;
  const code = callingCode(country);
  const local = useMemo(() => {
    const v = (value ?? '').trim();
    const compact = code.replace(/\s/g, '');
    if (fromValue && v.replace(/\s/g, '').startsWith(compact)) {
      // Drop the code (with or without its spaces) and keep what was typed after it.
      let i = 0, j = 0;
      while (i < v.length && j < compact.length) { if (v[i] === compact[j]) j++; else if (v[i] !== ' ') break; i++; }
      return v.slice(i).trim();
    }
    return v;
  }, [value, code, fromValue]);
  const emit = (cc: string, num: string) => {
    const n = num.trim();
    if (!n) return onChange('');
    if (n.startsWith('+')) return onChange(n); // a full international number typed or pasted
    onChange(`${callingCode(cc)} ${n.replace(/^0+(?=\d)/, '')}`.trim());
  };
  const options = useMemo(() => COUNTRIES.map((c) => ({ code: c.code, label: `${flag(c.code)} ${c.name} (${callingCode(c.code) || '—'})` })), []);
  return (
    <div className={clsx('input phone-box', invalid && 'border-bad', disabled && 'opacity-60', className)}>
      <Select
        aria-label="Country calling code"
        className="phone-cc"
        value={country}
        disabled={disabled}
        onChange={(e) => { setPicked(e.target.value); emit(e.target.value, local); }}
        renderValue={() => <><span className="flag" aria-hidden>{flag(country)}</span><span className="tabular-nums">{code || '+'}</span></>}
      >
        {options.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
      </Select>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        disabled={disabled}
        maxLength={maxLength}
        placeholder={placeholder ?? 'Phone number'}
        value={local}
        onChange={(e) => emit(country, e.target.value)}
        {...aria}
      />
    </div>
  );
}
