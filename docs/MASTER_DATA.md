# Master data, quick add and custom fields

**Settings → Master data** (`/settings/master-data`, Admin group in the sidebar) holds every
predefined list in one place. A change there applies to every form, filter and record that uses
the list. The old **Dropdown options** page now opens Master data.

## Lists

| List | Saved on | Rename everywhere |
| --- | --- | --- |
| Project category | Project.category | yes |
| Target group | ProjectCountry.targetGroup | yes |
| Client category | Client.category | yes |
| Vendor category | Vendor.category | yes |
| Department | User.department | yes |
| Designation | User.designation | yes |
| Document category | SharedFile.category | yes |
| Quota group | QuotaCell.group | yes |
| Language | market language | no (live links use it) |
| Link variable (UID parameter) | vendor uidParam | no (live links use it) |

Each list shows the standard values that ship with SampTrek plus the values your team added.
For each list you can:

- **Search** and **add** a value. Duplicates are refused in any letter case.
- **Rename** a value. When records already use it, the dialog offers *Also change N records that
  use it*; ticked, the saved records change too (`PATCH /custom-options/:id {everywhere}` or
  `POST /custom-options/rename-value` for a standard value).
- **Hide** a standard value or **remove** an added one. The confirm dialog shows how many records
  use the value (`GET /custom-options/usage?field=`). Existing records keep their value; it just stops
  being offered. Hidden standard values can be brought back.

Storage: `CustomOption {field, value, hidden}`. A row with `hidden: true` hides a standard value.

### Fixed lists

Project statuses, client and vendor statuses, project types, roles, security checks and quality
checks are shown read-only under **Fixed lists**: the code runs logic on these exact values
(status changes, redirects, fraud checks), so they cannot be renamed or removed.

## "+ Add new" inside fields

Every searchable dropdown (`Combobox`) can show a sticky **+ Add new** row:

- option lists (category, target group, language, link variable, document category…) save the new
  value to Master data, so it is offered everywhere at once;
- client and vendor pickers open the quick-add dialog;
- **people pickers** (project manager, sales person, task assignee, request owner) show
  **Add team member / Add project manager** for admins. It sends the normal team invitation
  (`POST /team`, with department and designation), so the person is saved in the database, gets the
  invite email and appears in every picker.

## Custom fields

Master data → **Custom fields** adds fields to the **client**, **vendor** and **project** forms.
Types: text, number, date, dropdown, multi-select, checkbox, email, phone, URL, file.

- Each field has a label, help text, required flag and on/off switch; dropdowns have choices.
  The key is made from the label and never changes; the type cannot change after creation.
- Up to 60 fields per module. Fields can be reordered.
- Values are saved as `customFields` (JSON) on the record and checked on the server by type
  (`apps/api/src/custom-fields/custom-fields.ts`). Unknown keys are refused; `null` clears a value;
  a partial update keeps other values.
- **Required** fields are checked when a form sends custom fields. Quick add, bulk import and
  SampBidx imports send none, so they keep working. File fields are never required (the file is
  uploaded after the record exists) and can be set when editing.
- Deleting a field asks first and shows how many records have a value for it.

API: `GET/POST /custom-fields`, `PATCH/DELETE /custom-fields/:id`, `GET /custom-fields/usage?module=`.

## Who may change master data

Feature **Master data** in Features & access (Admins and project managers by default). People
without it can pick values but not add, rename or hide them. The Super Admin can switch it off
per organisation. Reading options never needs it.

## Departments and designations

Team members have optional **department** and **designation** (Settings → Team, and the invite
form). Both lists live in Master data.

## Security "Apply all"

The project **Security** tab, the new-project Security section and vendor security overrides have
**Apply all**. It turns on every check except **URL protection** (vendor links stay without SIG, as
decided) and fraud checks your plan does not include. On a LIVE project it asks first. After saving
it reads the project back and shows each check as **On**, **Pending** (on, but needs a setting such
as a captcha key or a fraud provider) or **Failed** (not saved). Nothing is shown as on unless the
saved project says so.

## Single create entry

Projects are created from **Projects → Create project** only. The extra shortcuts (sidebar, header
Create menu, dashboard tiles, command palette, "From a brief" button) were removed; dashboard
buttons now open Projects.
