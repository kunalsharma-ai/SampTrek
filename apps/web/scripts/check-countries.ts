import { CALLING_CODES, callingCode, countryOfPhone } from '../lib/calling-codes.ts';
import { COUNTRIES } from '../lib/countries.ts';

/** Every country has one well-formed calling code, and phone numbers find their country. */
let failed = 0;
function ok(name: string, cond: boolean, got?: unknown) {
  if (!cond) { failed++; console.log(`✗ ${name}${got !== undefined ? ` (got ${JSON.stringify(got)})` : ''}`); }
}

const codes = COUNTRIES.map((c) => c.code);
ok('no duplicate countries', new Set(codes).size === codes.length);
for (const c of codes) ok(`calling code for ${c}`, /^\d{1,3}( \d{2,3})?$/.test(CALLING_CODES[c] ?? ''), CALLING_CODES[c]);
for (const k of Object.keys(CALLING_CODES)) ok(`${k} is a known country`, codes.includes(k));

const spot: Record<string, string> = { IN: '+91', US: '+1', GB: '+44', AE: '+971', CA: '+1', AU: '+61', DE: '+49', FR: '+33', JP: '+81', CN: '+86', BR: '+55', ZA: '+27', SG: '+65', SA: '+966', NG: '+234', MX: '+52', RU: '+7', KR: '+82', BS: '+1 242', JM: '+1 876', PR: '+1 787' };
for (const [c, want] of Object.entries(spot)) ok(`${c} is ${want}`, callingCode(c) === want, callingCode(c));

ok('+91 is India', countryOfPhone('+91 98765 43210') === 'IN');
ok('+1 415 is the US', countryOfPhone('+1 415 555 0100') === 'US');
ok('+1 242 is the Bahamas', countryOfPhone('+1 242 555 0100') === 'BS');
ok('+1 picks the preferred country', countryOfPhone('+1 416 555 0100', 'CA') === 'CA');
ok('+44 is the UK', countryOfPhone('+44 20 7946 0000') === 'GB');
ok('+7 is Russia', countryOfPhone('+7 495 000 00 00') === 'RU');
ok('no + means unknown', countryOfPhone('98765 43210') === null);

if (failed) { console.log(`${failed} country check(s) failed`); process.exit(1); }
console.log(`countries: ${codes.length} countries, calling codes ok`);
