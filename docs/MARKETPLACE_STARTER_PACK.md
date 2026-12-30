# Marketplace starter pack

A fresh SampTrek server prices and targets from its first start: it loads SampTrek's real rate card and the
Turn2Opinion, MyFrequentRewards and MyHealthOpinions attribute catalogues by itself (Kunal, 30 Dec 2026).

## What is in it

`apps/api/assets/marketplace-pack/` (the original files, unchanged):

| File | Loads as |
| --- | --- |
| `rate-card.html` | Rate card version "Starter pack", **activated** (Frequent Research Rate Cards, data version 2026.12) |
| `t2o.xlsx` | Turn2Opinion attribute catalogue (982 attributes) |
| `mfr.xlsx` | MyFrequentRewards attribute catalogue (283 attributes; the adult sheet is partial, as the workbook says) |
| `mho.xlsx` | MyHealthOpinions attribute catalogue (886 attributes) |

The rate card file may also be `rate-card.json`, `.xlsx`, `.csv` or `.docx` (any layout the rate card import reads
without AI). Catalogue files are named by panel; a workbook of another panel is refused ("is the T2O workbook, not MFR").

## When it loads

- A few seconds after the API starts (`StarterPackService`, never in tests), in the background, so a big catalogue
  (T2O has a 129,337-row city list; about 35 s for everything) never delays the API.
- Each item only if the server has **none** of its kind: no rate card version at all, or no catalogue for that panel.
  A server that already has its own is never changed, and an item is loaded **once**: a version the admins replace
  later is never brought back (collection `StarterPackRun`, one row per item, also a lock across API processes).
- It needs the first organisation (`pnpm create-admin`); before that it waits for the next start.
- Super Admin → Marketplace → Rate card shows "Starter pack" with each item's state, and **Load now** for items not
  loaded yet (for a server that was already running when the pack arrived, or after a failure).
- Uploading the same files by hand later is recognised (same SHA-256): nothing is imported twice.

## Settings (.env, optional)

- `MARKETPLACE_PACK_DIR`: use another folder (for example your own newer files).
- `MARKETPLACE_PACK=off`: never load at start (the Load now button still works).

## Updating the pack

Replace the files in `apps/api/assets/marketplace-pack/`. Only new servers pick them up; running servers import new
versions in Super Admin → Marketplace as before.

## API (Super Admin only)

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/super-admin/marketplace/starter-pack` | Pack folder and each item: loaded, skipped (server had one), missing, failed, pending, loading |
| POST | `/api/v1/super-admin/marketplace/starter-pack/load` | Loads what is not loaded yet; returns the items |

Audit: `marketplace.starter_pack_loaded` (actor empty when the server loaded it at start).
