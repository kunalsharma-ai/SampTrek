# Icons, country flags with calling codes, and dropdowns

One set of building blocks gives every form in SampTrek the same look. New screens get it by
using them; nothing is set per form.

## Field icons (components/field-icon.tsx)

- `Field` (components/ui.tsx), `Label` (components/help.tsx) and `FormField` (components/form/field.tsx)
  put a coloured icon chip in front of the label, picked from the label text: Email → mail,
  Phone → phone, Country → flag, State → map, City → building, Address → map pin, Currency/CPI →
  coins, Language → languages, Department → organisation chart, Designation → ID card,
  Employee ID → badge, Date → calendar, Gender → gender symbol, Salary → wallet, Status → status dot,
  Documents → file, and so on (`RULES`).
- Each icon has a colour family (money amber, people violet, places orange, contact sky/emerald,
  security rose…), with light and dark versions in app/fields.css. On focus the chip fills with its colour.
- A form can still pass `icon={X}` or `icon={null}`.

## Option icons

- `optionIcon(label)` gives options with a clear meaning their own icon: Male ♂, Female ♀,
  Non-binary, Prefer not to say, Yes/No, Desktop/Mobile/Tablet, Live/On hold/Closed, file formats,
  daily/weekly, roles, project types (Ad-hoc, Tracker, Longitudinal, Qualitative) and more.
  Anything else gets a coloured dot that is always the same colour for the same text.
- Shown in every dropdown, in checkbox and radio lists (only clear meanings), in gate question
  answers and in Marketplace answer pickers. Options that start with a flag show the flag.

## Dropdowns (components/form/select.tsx)

- `Select` replaces every native `<select>` (152 in 63 files) with the same props and `<option>`
  children: icon per option, check mark on the picked one, search box from 9 options, keyboard
  (↑/↓, Home/End, Enter, Escape, type to jump), and a short opening animation (off with reduced motion).
- The list opens in a layer above the page, so tables and dialogs never clip it, and flips upwards
  near the bottom of the screen.
- A hidden native select keeps forms, `required`, refs and `onChange(e.target.value)` as before.
  Multiple and sized selects stay native.
- Searchable pickers (`Combobox`) show the same option icons.

## Countries (components/country.tsx, lib/calling-codes.ts)

- `<Country code="IN" />` shows 🇮🇳 India +91 (flag, full name, calling code); `compact` shows
  the flag and ISO code with the name in the tooltip. `countryLabel('IN')` gives "🇮🇳 India (+91)" for
  option text.
- Calling codes for all 250 countries and territories, North American numbers with their area code
  (+1 242 Bahamas). `scripts/check-countries.ts` checks every code (part of `pnpm test`).
- Country pickers show the calling code and can be searched by it ("+91" or "91").
- Tables, reports, portals and project screens show countries this way.

## Phone numbers (components/form/phone-input.tsx)

- Phone fields have a country picker (flag, name and calling code, searchable) next to the number.
  The saved value is one string such as "+91 98765 43210", so the API and older numbers keep working.
  A pasted number with its own "+" code picks the country by itself.
- Used for client contacts, vendor contacts, quick add, the invoice profile, the vendor sign-up page
  and phone custom fields. SmartForm has a `phone` field type.

## "+ Add new" and permissions

- Master data lists (docs/MASTER_DATA.md) now include **Quota groups** (Gender, Age, Region…); the
  quota cell Group field is a dropdown with "+ Add new option".
- Custom-field dropdowns have "+ Add new option": the new choice is saved on the field for everyone.
- Feature **Master data** (Features & access): who may add, rename or hide options and custom fields.
  Default: Admins and project managers. Everyone can still pick options. The Super Admin can switch
  it off for an organisation; plans that include Projects include it.
- Fixed lists stay fixed: project type, statuses, request kinds and task priority drive reports and
  workflows. Extra values belong in custom fields.
