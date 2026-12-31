'use client';
import { SmartForm, type FormSchema, type Values } from '@/components/form/smart-form';
import { saveCustomOption, useOptionList } from '@/components/form/option-select';
import { useCustomFieldDefs } from '@/components/custom-fields/custom-fields';
import { customFromValues, customInitial, customSection, withFileHints } from '@/components/custom-fields/smart';
import { Loading } from '@/components/ui';
import { get } from '@/lib/api';
import { CLIENT_CATEGORIES, type CustomValues } from '@/lib/master-data';
import { checkPhone, checkWebsite, normaliseWebsite } from '@/lib/contact-rules';
import { suggestCode } from '@/lib/suggest';
import { canManageOptions, useMe } from '@/components/me';

export interface ClientDetail {
  id: string; name: string; code: string; status: string; website: string | null;
  contacts: { id: string; name: string; email: string | null; phone: string | null }[];
  billingAddress: string | null; taxId: string | null; logoUrl?: string | null;
  category?: string | null; customFields?: CustomValues | null;
}

/** Websites for a company name (Settings → Integrations → Company logos, Brandfetch). Remembered per name. */
const suggested = new Map<string, Promise<{ name: string; domain: string }[]>>();
export function suggestWebsites(name: string) {
  const n = name.trim().toLowerCase();
  if (n.length < 3) return Promise.resolve([]);
  if (!suggested.has(n)) suggested.set(n, get<{ enabled: boolean; results: { name: string; domain: string }[] }>(`/logos/suggest?name=${encodeURIComponent(n)}`).then((r) => r.results).catch(() => []));
  return suggested.get(n)!;
}

/** Add or edit a client. The same checks run on the server (contact-fields.ts). */
export function ClientForm({ client, taken, onSubmit, onCancel }: { client?: ClientDetail; taken: string[]; onSubmit: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const manageOptions = canManageOptions(useMe());
  const others = taken.filter((c) => c !== client?.code);
  const categories = useOptionList('clientCategory', CLIENT_CATEGORIES);
  const defs = useCustomFieldDefs('client');
  if (!defs) return <Loading />;
  const schema: FormSchema = {
    sections: [
      {
        columns: client ? 3 : 2,
        fields: [
          { name: 'name', type: 'text', label: 'Name', required: true, maxLength: 200, placeholder: 'e.g. Acme Research' },
          {
            name: 'code', type: 'text', label: 'Code', required: true, pattern: [/^[A-Za-z0-9_-]{2,20}$/, 'Use 2–20 letters, digits, - or _.'], hint: 'Short and unique; used in project codes and reports',
            validate: (v) => (others.includes(String(v).trim().toUpperCase()) ? 'Another client already uses this code.' : null),
            suggest: client ? undefined : (v) => { const c = suggestCode(String(v.name ?? ''), others); return c ? { value: c, reason: 'from the name, not used yet' } : null; },
          },
          ...(client ? [{ name: 'status', type: 'segmented' as const, label: 'Status', options: [{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }] }] : []),
          {
            name: 'website', type: 'text', label: 'Website', span: 'full', placeholder: 'acme.com', maxLength: 300,
            hint: 'We add https:// for you.', validate: checkWebsite,
            suggest: (v) => {
              const w = normaliseWebsite(String(v.website ?? ''));
              if (w && w !== String(v.website).trim()) return { value: w, reason: 'full address' };
              const mail = ((v.contacts as { email?: string }[]) ?? []).map((c) => c.email?.split('@')[1]).find((d) => d && !/gmail|yahoo|outlook|hotmail|icloud|proton|rediff|zoho/i.test(d));
              if (!String(v.website ?? '').trim() && mail) return { value: `https://${mail}`, reason: 'from the contact’s email' };
              // From the company name, when a Brandfetch key is set (the logo then comes by itself).
              if (!String(v.website ?? '').trim()) return suggestWebsites(String(v.name ?? '')).then((r) => (r[0] ? { value: `https://${r[0].domain}`, reason: `website of ${r[0].name}` } : null));
              return null;
            },
          },
          {
            name: 'category', type: 'select', label: 'Category', creatable: manageOptions, span: 'full', placeholder: 'Choose or type to add',
            options: [...categories.all, ...(client?.category && !categories.all.includes(client.category) ? [client.category] : [])].map((c) => ({ value: c, label: c })),
            hint: 'From Master data. Type a new one to add it for everyone.',
          },
        ],
      },
      {
        title: 'Contacts',
        description: 'At least one person, with an email. Phone numbers are optional.',
        fields: [{ name: 'contacts', type: 'group', label: 'Contacts', itemLabel: 'Contact', minItems: 1, maxItems: 20, fields: [
          { name: 'name', type: 'text', label: 'Name', required: true, maxLength: 200 },
          { name: 'email', type: 'email', label: 'Email', required: true },
          { name: 'phone', type: 'phone', label: 'Phone', placeholder: '98765 43210', validate: checkPhone },
        ], validate: (v) => {
          const emails = ((v as { email?: string }[]) ?? []).map((c) => c.email?.trim().toLowerCase()).filter(Boolean);
          return new Set(emails).size !== emails.length ? 'Two contacts use the same email address.' : null;
        }, props: { columns: 3, hideLabel: true } }],
      },
      {
        title: 'Billing',
        description: 'Printed under “Bill to” on invoice PDFs.',
        columns: 3,
        fields: [
          { name: 'billingAddress', type: 'textarea', label: 'Billing address', span: 2, maxLength: 1000 },
          { name: 'taxId', type: 'text', label: 'Tax ID', hint: 'VAT, GST or similar', maxLength: 80 },
        ],
      },
      ...withFileHints(defs, client?.customFields, customSection(defs, !!client)),
    ],
  };
  const initial: Values | undefined = client
    ? {
        name: client.name, code: client.code, status: client.status, website: client.website ?? '',
        contacts: client.contacts.map((c) => ({ name: c.name, email: c.email ?? '', phone: c.phone ?? '' })),
        billingAddress: client.billingAddress ?? '', taxId: client.taxId ?? '', category: client.category ?? '',
        ...customInitial(defs, client.customFields),
      }
    : undefined;

  async function submit(v: Values) {
    const contacts = (v.contacts as { name: string; email: string; phone: string }[]).map((c) => ({ name: c.name, email: c.email || null, phone: c.phone || null }));
    const category = String(v.category ?? '').trim();
    if (category && !categories.all.some((c) => c.toLowerCase() === category.toLowerCase())) await saveCustomOption('clientCategory', category);
    await onSubmit({
      name: v.name, code: v.code, ...(client ? { status: v.status } : {}),
      website: normaliseWebsite(String(v.website ?? '')) ?? null,
      billingAddress: v.billingAddress || null, taxId: v.taxId || null, contacts,
      category: category || null,
      ...(defs?.length ? { customFields: await customFromValues(defs, v, client ? { clientId: client.id } : null, client?.customFields) } : {}),
    });
  }
  return <SmartForm key={client?.id ?? 'new'} schema={schema} initial={initial} onSubmit={submit} submitLabel={client ? 'Save changes' : 'Save client'} onCancel={onCancel} draftKey={client ? undefined : 'client-new'} />;
}
