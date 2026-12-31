'use client';
import { SmartForm, type FieldDef, type FormSchema, type Values } from '@/components/form/smart-form';
import { checkPhone, checkRedirectUrl, checkWebsite, guessFromComplete, normaliseWebsite, VENDOR_REDIRECTS } from '@/lib/contact-rules';
import { hostOf, suggestCode } from '@/lib/suggest';
import { saveCustomOption, useOptionList } from '@/components/form/option-select';
import { useCustomFieldDefs } from '@/components/custom-fields/custom-fields';
import { customFromValues, customInitial, customSection, withFileHints } from '@/components/custom-fields/smart';
import { suggestWebsites } from '@/components/parties/client-form';
import { Loading } from '@/components/ui';
import { LINK_VARIABLES, VENDOR_CATEGORIES, type CustomValues } from '@/lib/master-data';
import { canManageOptions, useMe } from '@/components/me';

export interface VendorDetail {
  id: string; name: string; code: string; status: string; website: string | null;
  contactName: string | null; contactEmail: string | null; contactPhone: string | null;
  redirectAllowedDomains: string[]; callbackUrlTemplate: string | null; redirectUrls: Record<string, string> | null; logoUrl?: string | null;
  securityOverrides?: Record<string, boolean> | null;
  payoutSharePercent?: number | null; autoAssign?: boolean; portalHidePayout?: boolean; uidParam?: string | null; uidMacro?: string | null;
  category?: string | null; customFields?: CustomValues | null;
}

const DOMAIN = /^(\*\.)?[a-z0-9.-]+\.[a-z]{2,}$|^localhost$/i;
const key = (s: string) => `r_${s}`;

/**
 * Add or edit a vendor, with every redirect the vendor gives (complete, terminate, quota full,
 * security, and the rarer ones) next to the server-to-server callback.
 */
export function VendorForm({ vendor, taken, onSubmit, onCancel }: { vendor?: VendorDetail; taken: string[]; onSubmit: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const manageOptions = canManageOptions(useMe());
  const others = taken.filter((c) => c !== vendor?.code);
  const categories = useOptionList('vendorCategory', VENDOR_CATEGORIES);
  const variables = useOptionList('uidParam', LINK_VARIABLES);
  const defs = useCustomFieldDefs('vendor');
  const redirectField = (r: (typeof VENDOR_REDIRECTS)[number]): FieldDef => ({
    name: key(r.status), type: 'text', label: r.label, span: 'full', hint: r.hint, validate: checkRedirectUrl,
    placeholder: r.status === 'COMPLETE' ? 'https://panel.example.com/end?status=complete&uid={respondent_uid}' : undefined,
    suggest: r.main && r.status !== 'COMPLETE'
      ? (v) => {
          if (String(v[key(r.status)] ?? '').trim()) return null;
          const g = guessFromComplete(String(v[key('COMPLETE')] ?? ''))[r.status];
          return g ? { value: g, reason: 'from the complete URL; check it with the vendor' } : null;
        }
      : undefined,
  });
  if (!defs) return <Loading />;
  const withCurrent = (list: string[], cur?: string | null) => [...list, ...(cur && !list.includes(cur) ? [cur] : [])].map((c) => ({ value: c, label: c }));
  const schema: FormSchema = {
    sections: [
      {
        columns: vendor ? 3 : 2,
        fields: [
          { name: 'name', type: 'text', label: 'Name', required: true, maxLength: 200, placeholder: 'e.g. Nordic Panels' },
          {
            name: 'code', type: 'text', label: 'Code', required: true, pattern: [/^[A-Za-z0-9_-]{2,20}$/, 'Use 2–20 letters, digits, - or _.'],
            hint: 'Sent to redirects as the vendor ID ({vendor_id})',
            validate: (v) => (others.includes(String(v).trim().toUpperCase()) ? 'Another vendor already uses this code.' : null),
            suggest: vendor ? undefined : (v) => { const c = suggestCode(String(v.name ?? ''), others); return c ? { value: c, reason: 'from the name, not used yet' } : null; },
          },
          ...(vendor ? [{ name: 'status', type: 'segmented' as const, label: 'Status', options: [{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }] }] : []),
          { name: 'category', type: 'select', label: 'Category', creatable: manageOptions, span: 'full', placeholder: 'Choose or type to add', options: withCurrent(categories.all, vendor?.category), hint: 'From Master data. Type a new one to add it for everyone.' },
        ],
      },
      {
        title: 'Contact',
        columns: 2,
        fields: [
          { name: 'contactName', type: 'text', label: 'Contact name', maxLength: 200 },
          { name: 'contactEmail', type: 'email', label: 'Contact email' },
          { name: 'contactPhone', type: 'phone', label: 'Phone', placeholder: '98765 43210', validate: checkPhone },
          {
            name: 'website', type: 'text', label: 'Website', placeholder: 'panel.example.com', validate: checkWebsite, hint: 'The logo is taken from here by itself.',
            suggest: (v) => {
              if (String(v.website ?? '').trim()) return null;
              const mail = String(v.contactEmail ?? '').split('@')[1];
              if (mail && !/gmail|yahoo|outlook|hotmail|icloud|proton|rediff|zoho/i.test(mail)) return { value: `https://${mail}`, reason: 'from the contact’s email' };
              return suggestWebsites(String(v.name ?? '')).then((r) => (r[0] ? { value: `https://${r[0].domain}`, reason: `website of ${r[0].name}` } : null));
            },
          },
        ],
      },
      {
        id: 'payout',
        title: 'Payout, projects and links',
        description: 'Payout share: the part of the client CPI this vendor is paid. Example: a project won at 10 USD CPI with a 60% share pays the vendor 6 USD per complete, and your profit is 4 USD. It fills the payout whenever the vendor is added to a market, and you can still change it there.',
        columns: 2,
        fields: [
          { name: 'payoutShare', type: 'number', label: 'Payout share (% of client CPI)', min: 0, max: 100, placeholder: 'e.g. 60', required: (v) => !!v.autoAssign, hint: 'Needed for Auto assign' },
          { name: 'autoAssign', type: 'switch', label: 'Auto assign to new projects', hint: 'Added to every market of each new project, paid its payout share' },
          { name: 'portalHidePayout', type: 'switch', label: 'Hide CPI and payout in vendor login', hint: 'The vendor still sees its projects, links and completes, but no prices or payout amounts' },
          { name: 'uidParam', type: 'select', creatable: true, options: withCurrent(variables.all, vendor?.uidParam), label: 'Link variable', placeholder: 'vid', pattern: [/^[A-Za-z0-9_.-]{1,64}$/, 'Use letters, numbers, dot, dash or underscore.'], hint: 'The name in the entry link (?vid=…). Empty = vid' },
          {
            name: 'uidMacro', type: 'text', label: "Vendor's respondent variable", placeholder: '{TID}', pattern: [/^(\{[A-Za-z0-9_]{1,40}\}|\[[A-Za-z0-9_]{1,40}\])$/, 'Write it as the vendor does, e.g. {TID} or [RID].'],
            hint: 'Put into every entry link for this vendor, e.g. …/s/Bgxns5AjdOEFiJMR?vid={TID}, so the link is ready to hand over',
          },
        ],
      },
      {
        id: 'redirects',
        title: 'Redirects',
        description: (
          <>
            Where SampTrek sends this vendor’s respondents after the survey. Every project uses these automatically (they are prebuilt into each project’s Redirects tab), and a project can still change them.
            {' '}Macros: <code>{'{respondent_uid}'}</code> <code>{'{vendor_id}'}</code> <code>{'{country_code}'}</code> <code>{'{project_code}'}</code> <code>{'{status}'}</code>.
          </>
        ),
        fields: VENDOR_REDIRECTS.filter((r) => r.main).map(redirectField),
      },
      {
        title: 'More statuses (optional)',
        description: 'Leave empty to reuse the security or terminate URL above.',
        fields: VENDOR_REDIRECTS.filter((r) => !r.main).map(redirectField),
      },
      {
        title: 'Callback and domains',
        fields: [
          {
            name: 'callback', type: 'text', label: 'Callback URL (server to server)', span: 'full', placeholder: 'https://panel.example.com/cb?uid={uid}&status={status}',
            hint: 'Optional. Called in the background when a respondent finishes. Macros: {uid} {status} {vendor_id} {country_code} {project_code}',
            validate: (v) => {
              const s = String(v ?? '').trim();
              if (!s) return null;
              try { const u = new URL(s.replace(/\{[a-z_]+\}/g, 'x')); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { return 'Use a full address starting with https:// or http://'; }
              return null;
            },
          },
          {
            name: 'domains', type: 'tags', label: 'Extra redirect domains', span: 'full', placeholder: 'panel.example.com, then Enter',
            hint: 'The hosts of the redirect URLs above are added for you. Add others this vendor may use.',
            props: { normalise: (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), validateTag: (t: string) => (DOMAIN.test(t) ? null : 'use a hostname like example.com or *.example.com') },
            suggest: (v) => { const h = hostOf(String(v.callback ?? '')); return h && !(v.domains as string[]).includes(h) ? { value: [...(v.domains as string[]), h], label: h, reason: 'the callback URL’s host' } : null; },
          },
        ],
      },
      ...withFileHints(defs, vendor?.customFields, customSection(defs, !!vendor)),
    ],
  };
  const initial: Values | undefined = vendor
    ? {
        name: vendor.name, code: vendor.code, status: vendor.status,
        contactName: vendor.contactName ?? '', contactEmail: vendor.contactEmail ?? '', contactPhone: vendor.contactPhone ?? '', website: vendor.website ?? '',
        callback: vendor.callbackUrlTemplate ?? '', domains: vendor.redirectAllowedDomains,
        category: vendor.category ?? '', ...customInitial(defs, vendor.customFields),
        payoutShare: vendor.payoutSharePercent ?? '', autoAssign: !!vendor.autoAssign, portalHidePayout: !!vendor.portalHidePayout, uidParam: vendor.uidParam ?? '', uidMacro: vendor.uidMacro ?? '',
        ...Object.fromEntries(VENDOR_REDIRECTS.map((r) => [key(r.status), vendor.redirectUrls?.[r.status] ?? ''])),
      }
    : undefined;

  async function submit(v: Values) {
    const category = String(v.category ?? '').trim();
    if (category && !categories.all.some((c) => c.toLowerCase() === category.toLowerCase())) await saveCustomOption('vendorCategory', category);
    const variable = String(v.uidParam ?? '').trim();
    if (variable && !variables.all.includes(variable)) await saveCustomOption('uidParam', variable);
    await onSubmit({
      category: category || null,
      ...(defs?.length ? { customFields: await customFromValues(defs, v, vendor ? { vendorId: vendor.id } : null, vendor?.customFields) } : {}),
      name: v.name, code: v.code, ...(vendor ? { status: v.status } : {}),
      contactName: v.contactName || null, contactEmail: v.contactEmail || null, contactPhone: v.contactPhone || null,
      website: normaliseWebsite(String(v.website ?? '')) ?? null,
      callbackUrlTemplate: v.callback || null,
      redirectAllowedDomains: v.domains,
      payoutSharePercent: v.payoutShare === '' || v.payoutShare == null ? null : Number(v.payoutShare),
      autoAssign: !!v.autoAssign,
      portalHidePayout: !!v.portalHidePayout,
      uidParam: String(v.uidParam ?? '').trim() || null,
      uidMacro: String(v.uidMacro ?? '').trim() || null,
      redirectUrls: Object.fromEntries(VENDOR_REDIRECTS.map((r) => [r.status, String(v[key(r.status)] ?? '').trim() || null])),
    });
  }
  return <SmartForm key={vendor?.id ?? 'new'} schema={schema} initial={initial} onSubmit={submit} submitLabel={vendor ? 'Save changes' : 'Save vendor'} onCancel={onCancel} draftKey={vendor ? undefined : 'vendor-new'} />;
}
