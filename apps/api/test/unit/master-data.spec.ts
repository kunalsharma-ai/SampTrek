import { BadRequestException } from '@nestjs/common';
import { cleanValues, keyFromLabel, type FieldDef } from '../../src/custom-fields/custom-fields';
import { emailDomain, hostOf, iconCandidates } from '../../src/parties/auto-logo';

const def = (key: string, type: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label: key, type, options: [], required: false, active: true, ...extra });

describe('custom fields: keys', () => {
  it('makes a readable key and keeps it unique', () => {
    expect(keyFromLabel("Account manager's region", new Set())).toBe('account_manager_s_region');
    expect(keyFromLabel('Région', new Set())).toBe('region');
    expect(keyFromLabel('2nd contact', new Set())).toBe('f_2nd_contact');
    expect(keyFromLabel('Region', new Set(['region']))).toBe('region_2');
    expect(keyFromLabel('!!!', new Set())).toBe('field');
  });
});

describe('custom fields: values', () => {
  const defs = [
    def('notes', 'text'), def('budget', 'number'), def('due', 'date'),
    def('tier', 'select', { options: ['Gold', 'Silver'] }), def('tags', 'multiselect', { options: ['A', 'B'] }),
    def('nda', 'checkbox'), def('mail', 'email'), def('tel', 'phone'), def('site', 'url'), def('brief', 'file'),
  ];

  it('accepts and normalises every type', () => {
    const out = cleanValues(defs, {
      notes: ' hi ', budget: '12.5', due: '2026-12-31', tier: 'Gold', tags: ['A', 'A', 'B'], nda: true,
      mail: ' Ops@Acme.COM ', tel: '+91 98765 43210', site: 'https://acme.com', brief: { id: 'f1', name: 'brief.pdf' },
    }, undefined, { checkRequired: true, fileIds: new Set(['f1']) });
    expect(out).toEqual({ notes: 'hi', budget: 12.5, due: '2026-12-31', tier: 'Gold', tags: ['A', 'B'], nda: true, mail: 'ops@acme.com', tel: '+91 98765 43210', site: 'https://acme.com', brief: { id: 'f1', name: 'brief.pdf' } });
  });

  it('refuses wrong values, unknown fields and missing files', () => {
    const bad = (v: Record<string, unknown>) => () => cleanValues(defs, v, undefined, { checkRequired: false, fileIds: new Set() });
    for (const v of [{ budget: 'x' }, { due: '31/12/2026' }, { tier: 'Bronze' }, { tags: ['C'] }, { nda: 'yes' }, { mail: 'nope' }, { tel: 'abc' }, { site: 'ftp://x.com' }, { site: 'acme.com' }, { brief: { id: 'zz', name: 'a' } }, { other: 1 }]) {
      expect(bad(v)).toThrow(BadRequestException);
    }
  });

  it('keeps existing values, clears with null, skips switched-off fields', () => {
    const out = cleanValues([def('a', 'text'), def('b', 'text'), def('c', 'text', { active: false })], { b: null, c: 'x' }, { a: 'keep', b: 'drop' }, { checkRequired: false });
    expect(out).toEqual({ a: 'keep' });
  });

  it('checks required fields (but never files) and a required checkbox must be ticked', () => {
    const req = [def('r', 'text', { required: true }), def('f', 'file', { required: true }), def('ok', 'checkbox', { required: true })];
    expect(() => cleanValues(req, { ok: true }, undefined, { checkRequired: true })).toThrow(/r is required/);
    expect(() => cleanValues(req, { r: 'x', ok: false }, undefined, { checkRequired: true })).toThrow(/ok is required/);
    expect(cleanValues(req, { r: 'x', ok: true }, undefined, { checkRequired: true })).toEqual({ r: 'x', ok: true });
  });
});

describe('auto logos: domains', () => {
  it('reads a host from a website', () => {
    expect(hostOf('https://www.Acme.com/about')).toBe('acme.com');
    expect(hostOf('acme.co.uk')).toBe('acme.co.uk');
    expect(hostOf('http://localhost:3000')).toBeNull();
    expect(hostOf('http://10.0.0.1')).toBeNull();
    expect(hostOf('intranet')).toBeNull();
    expect(hostOf('')).toBeNull();
  });

  it('uses company email domains, never free mail', () => {
    expect(emailDomain('ana@acme.com')).toBe('acme.com');
    expect(emailDomain('ana@gmail.com')).toBeNull();
    expect(emailDomain('ana@zoho.com')).toBeNull();
    expect(emailDomain('no-at-sign')).toBeNull();
  });

  it('ranks icons: apple-touch-icon, large sized, svg, small, then well-known paths', () => {
    const html = `<head>
      <link rel="icon" href="/fav-16.png" sizes="16x16">
      <link rel="icon" type="image/svg+xml" href="/logo.svg">
      <link rel="icon" href="/fav-192.png" sizes="192x192">
      <link rel='apple-touch-icon' href='/touch.png'>
      <link rel="icon" href="data:image/png;base64,AAA">
      <link rel="stylesheet" href="/x.css">
    </head>`;
    expect(iconCandidates(html, 'https://acme.com/')).toEqual([
      'https://acme.com/touch.png', 'https://acme.com/logo.svg', 'https://acme.com/fav-192.png', 'https://acme.com/fav-16.png',
      'https://acme.com/apple-touch-icon.png', 'https://acme.com/favicon.ico',
    ]);
  });
});
