# Super Admin → Marketplace: the simple view

Super Admin → Marketplace opens on **Simple view**: four big cards instead of six tabs. **Expert view** (top right) keeps every old tab (catalogue upload, targeting table, rate card versions, CPI & feasibility model, simulator, ready-made audiences).

| Card | What it asks | What it changes |
| --- | --- | --- |
| Change prices | Six sliders: lowest price as % of the normal price, lowest price anywhere, days before the first complete, days to reach everyone, most field days, soft launch size | Rate card settings `benchmark.percentOfGrid`, `benchmark.globalFloor`, `feasibility.setupDays`, `feasibility.daysToReachAll`, `feasibility.maxDays`, `launch.softDefaultPct` |
| Choose what users can target | Groups (Demographics, Income, Healthcare…) with one switch each; inside a group, how much the group and each question add to the price, a switch per question, and "How many people give each answer" | `PUT attributes` with `filter.category`; `attributes/batch`; rate card `categoryUplift`; `PUT model/attributes/:panel/:key` (`upliftPct`, `shares`) |
| How many people we can reach | A slider per country, 100% = normal | Rate card market feasibility factor (5th market column) |
| Check a price | Country, who, survey length, how many qualify, completes | Nothing: `POST simulate` on the active rate card |

Every change waits in one bar at the bottom ("N changes not saved yet", Undo all, Save). Saving a rate card change copies the active version, changes the copy and activates it, so the previous version stays in the history (Expert view → Rate card).

The screens never show the words uplift, grid or feasibility factor. Each slider shows a live example (a 15-minute survey, 30% incidence, 500 completes in the US) with the old value next to it.

API added for this view: `GET super-admin/marketplace/groups?panel=` (categories with total, offered and three example names; personal data and free text are not counted), `category` in the bulk filter of `PUT super-admin/marketplace/attributes` and in `GET super-admin/marketplace/model/attributes`, and `settingId` on each model row.
